import type { Candle, ManagedMoney, MarketData } from '../../src/data/types';
import { COMMODITIES, contractTickers, DXY_TICKER } from '../../src/data/commodities';
import { newStats, pool, type RequestStats } from '../http';
import { mergeBars } from '../us/assemble';
import { fetchYahooBars, fetchYahooDaily } from '../us/yahoo';
import { assembleCommodities } from './assemble';
import { fetchManagedMoney } from './cftc';

/**
 * Keeps the commodities board fresh.
 *
 *  - On start: about nine days of 5-minute bars for the two nearest contract months of every
 *    commodity and for the dollar index (four full CME days before today, for relative volume).
 *  - While the CME day is open (Sunday 18:00 to Friday 17:00 New York): re-reads the last few hours
 *    every couple of minutes. If Yahoo starts saying "slow down", it waits longer between rounds.
 *  - Every hour: each contract's daily bars, for the settlement the day's move is measured from.
 *  - Over the weekend and the daily break: a cheap check every 15 minutes.
 *  - Every few hours: managed money's weekly positioning from the CFTC.
 */
export interface CommoditiesEngineOptions {
  /** Minutes between refresh rounds while the market is open. */
  refreshMinutes: number;
  /** Read managed money's weekly positioning from the CFTC (the "managed money positioned the same way" check). */
  positioning: boolean;
  concurrency: number;
  log: (msg: string) => void;
}

export interface CommoditiesStatus {
  phase: 'starting' | 'loading' | 'ready' | 'error';
  marketOpen: boolean;
  sessionDate: string | null;
  lastRefresh: number | null;
  nextRefresh: number | null;
  refreshMinutes: number;
  /** The Tuesday of the CFTC report in use. */
  positioningWeek: string | null;
  lastError: string | null;
  stats: RequestStats;
}

const MIN = 60_000;
const DAY = 1440 * MIN;
const HISTORY_DAYS = 9; // four full CME days before today, across a weekend and a holiday
const RECENT_MIN = 180; // each round re-reads the last three hours
const SETTLEMENT_MIN = 60;
const CLOSED_CHECK_MIN = 15;
const RETRY_MIN = 5;
const POSITIONING_HOURS = 6;
const NOTE = 'Yahoo Finance (CME Group and ICE US futures, may be delayed) · CFTC weekly positioning';

export class CommoditiesEngine {
  /** 5-minute bars by Yahoo ticker. */
  private bars = new Map<string, Candle[]>();
  /** Daily bars by Yahoo ticker (settlements), and when they were read. */
  private daily = new Map<string, { at: number; bars: Candle[] }>();
  private managedMoney: Map<string, ManagedMoney> | null = null;
  private positioningAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private busy = false;
  private cached: { version: number; data: MarketData | null } = { version: -1, data: null };
  private interval: number;
  version = 0;
  readonly status: CommoditiesStatus;

  constructor(private readonly opts: CommoditiesEngineOptions) {
    this.interval = opts.refreshMinutes;
    this.status = {
      phase: 'starting', marketOpen: false, sessionDate: null, lastRefresh: null, nextRefresh: null,
      refreshMinutes: opts.refreshMinutes, positioningWeek: null, lastError: null, stats: newStats(),
    };
  }

  /** What to read now: each commodity's two nearest contract months (they change at the roll). */
  tickers(now = Date.now()) {
    return COMMODITIES.map(c => [c.symbol, contractTickers(c, now)] as const);
  }

  /** The board's market file, rebuilt only when something changed. */
  marketData(now = Date.now()): MarketData | null {
    if (this.cached.version === this.version && this.cached.data) return this.cached.data;
    const data = assembleCommodities({
      now,
      contracts: new Map(this.tickers(now).map(([symbol, tickers]) => [symbol, tickers.map(ticker => ({ ticker, bars: this.bars.get(ticker) ?? [], daily: this.daily.get(ticker)?.bars }))])),
      dxy: this.bars.get(DXY_TICKER) ?? [],
      managedMoney: this.managedMoney,
      source: 'Commodities',
      note: NOTE,
    });
    if (data) {
      this.status.marketOpen = !!data.marketOpen;
      this.status.sessionDate = data.sessionDate ?? null;
    }
    this.cached = { version: this.version, data };
    return data;
  }

  async start(): Promise<void> {
    this.status.phase = 'loading';
    await this.refresh();
    this.status.phase = this.marketData() ? 'ready' : 'error';
    if (this.status.phase === 'error') this.status.lastError = this.status.lastError ?? 'no commodities data could be loaded';
    this.schedule();
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  /** One pass: full history for anything new (a first start, a new contract month), the last few hours for the rest. */
  async refresh(now = Date.now()): Promise<RequestStats> {
    if (this.busy) return newStats();
    this.busy = true;
    const started = Date.now();
    const stats = newStats();
    const contracts = this.tickers(now).flatMap(([, tickers]) => tickers);
    const wanted = [...contracts, DXY_TICKER];
    const settlementsDue = contracts.filter(t => now - (this.daily.get(t)?.at ?? 0) >= SETTLEMENT_MIN * MIN);
    let lastError: string | null = null;
    try {
      await pool(wanted, this.opts.concurrency, async ticker => {
        if (this.stopped) return;
        const have = this.bars.get(ticker);
        const last = have?.length ? have[have.length - 1].t : null;
        // From the last bar we hold (after a sleep, the whole gap), at most the full history.
        const from = Math.max(now - HISTORY_DAYS * DAY, last == null ? 0 : Math.min(now - RECENT_MIN * MIN, last));
        try {
          const y = await fetchYahooBars(ticker, from, now, stats);
          if (y.candles.length) this.bars.set(ticker, mergeBars(have ?? [], y.candles, HISTORY_DAYS));
        } catch (e) {
          lastError = `${ticker}: ${e instanceof Error ? e.message : e}`;
        }
      });
      await pool(settlementsDue, this.opts.concurrency, async ticker => {
        if (this.stopped) return;
        try {
          this.daily.set(ticker, { at: now, bars: await fetchYahooDaily(ticker, stats) });
        } catch (e) {
          lastError = `${ticker} (daily): ${e instanceof Error ? e.message : e}`;
        }
      });
    } finally {
      this.busy = false;
    }
    // Forget contract months that have rolled off.
    const keep = new Set(wanted);
    for (const ticker of this.bars.keys()) if (!keep.has(ticker)) this.bars.delete(ticker);
    for (const ticker of this.daily.keys()) if (!keep.has(ticker)) this.daily.delete(ticker);

    await this.refreshPositioning(now, stats);
    this.version++;
    for (const k of Object.keys(stats) as Array<keyof RequestStats>) this.status.stats[k] += stats[k];
    const unreachable = stats.ok === 0 && stats.requests > 0;
    if (!unreachable) this.status.lastRefresh = Date.now();
    this.status.lastError = unreachable
      ? `Yahoo Finance is not answering from this network (${(lastError as string | null)?.split(': ').slice(1).join(': ') || 'no reply'}). Retrying every ${RETRY_MIN} minutes.`
      : lastError;
    const throttledShare = stats.requests ? stats.throttled / stats.requests : 0;
    this.interval = throttledShare > 0.05 ? Math.min(15, this.interval * 2) : Math.max(this.opts.refreshMinutes, Math.round(this.interval / 1.5));
    this.status.refreshMinutes = this.interval;
    if (unreachable) this.opts.log(`Commodities: ${this.status.lastError}`);
    else this.opts.log(`Commodities round: ${wanted.length} series${settlementsDue.length ? ` + ${settlementsDue.length} settlements` : ''} in ${((Date.now() - started) / 1000).toFixed(0)}s · ${stats.ok} ok · ${stats.throttled} throttled · ${stats.failed} failed`);
    return stats;
  }

  private async refreshPositioning(now: number, stats: RequestStats) {
    if (!this.opts.positioning || now - this.positioningAt < POSITIONING_HOURS * 60 * MIN) return;
    try {
      const found = await fetchManagedMoney(now, stats);
      if (found.size) {
        this.managedMoney = found;
        this.status.positioningWeek = [...found.values()].map(p => p.weekTo).sort().at(-1) ?? null;
      }
      this.positioningAt = now;
    } catch (e) {
      this.positioningAt = now - (POSITIONING_HOURS - 1) * 60 * MIN; // try again in an hour
      this.opts.log(`Commodities: no CFTC positioning this time (${e instanceof Error ? e.message : e})`);
    }
  }

  private schedule() {
    if (this.stopped) return;
    const now = Date.now();
    const data = this.marketData(now);
    const wait = !data ? RETRY_MIN * MIN : data.marketOpen ? this.interval * MIN : CLOSED_CHECK_MIN * MIN;
    this.status.nextRefresh = now + wait;
    this.timer = setTimeout(async () => {
      try {
        await this.refresh();
        if (this.marketData()) this.status.phase = 'ready';
      } catch (e) {
        this.status.lastError = String(e);
      }
      this.schedule();
    }, wait);
  }
}
