import type { Candle, MarketData } from '../../src/data/types';
import { FX_CURRENCIES, FX_PAIRS, futuresTickers } from '../../src/data/forex';
import { newStats, pool, type RequestStats } from '../http';
import { mergeBars } from '../us/assemble';
import { fetchYahooBars } from '../us/yahoo';
import { assembleForex } from './assemble';
import { fetchPositioning, type CurrencyPositioning } from './cftc';

/**
 * Keeps the forex board fresh.
 *
 *  - On start: about nine days of 5-minute bars for every pair's spot rate and for the two
 *    nearest CME futures of each currency (four full FX days before today, for relative volume).
 *  - While FX is open (Sunday 17:00 to Friday 17:00 New York): re-reads the last few hours every
 *    couple of minutes. If Yahoo starts saying "slow down", it waits longer between rounds.
 *  - Over the weekend: a cheap check every 15 minutes, so Sunday's open is picked up quickly.
 *  - Every few hours: hedge funds' weekly positioning from the CFTC.
 */
export interface ForexEngineOptions {
  /** Minutes between refresh rounds while FX is open. */
  refreshMinutes: number;
  /** Read hedge funds' weekly positioning from the CFTC. */
  positioning: boolean;
  concurrency: number;
  log: (msg: string) => void;
}

export interface ForexStatus {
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
const HISTORY_DAYS = 9; // four full FX days before today, across a weekend and a holiday
const RECENT_MIN = 180; // each round re-reads the last three hours
const CLOSED_CHECK_MIN = 15;
const RETRY_MIN = 5;
const POSITIONING_HOURS = 6;
const NOTE = 'Yahoo Finance spot · CME futures volume (about 10 min delayed) · CFTC weekly positioning';

export class ForexEngine {
  /** 5-minute bars by Yahoo ticker. */
  private bars = new Map<string, Candle[]>();
  private positioning: Map<string, CurrencyPositioning> | null = null;
  private positioningAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private busy = false;
  private cached: { version: number; data: MarketData | null } = { version: -1, data: null };
  private interval: number;
  version = 0;
  readonly status: ForexStatus;

  constructor(private readonly opts: ForexEngineOptions) {
    this.interval = opts.refreshMinutes;
    this.status = {
      phase: 'starting', marketOpen: false, sessionDate: null, lastRefresh: null, nextRefresh: null,
      refreshMinutes: opts.refreshMinutes, positioningWeek: null, lastError: null, stats: newStats(),
    };
  }

  /** What to read now: every pair's spot ticker, and each currency's two nearest futures (they change at the roll). */
  tickers(now = Date.now()) {
    const spot = FX_PAIRS.map(p => [p.symbol, p.ticker] as const);
    const futures = Object.values(FX_CURRENCIES)
      .filter(c => c.future)
      .map(c => [c.code, futuresTickers(c.future!.root, c.future!.cycle, now)] as const);
    return { spot, futures };
  }

  /** The board's market file, rebuilt only when something changed. */
  marketData(now = Date.now()): MarketData | null {
    if (this.cached.version === this.version && this.cached.data) return this.cached.data;
    const { spot, futures } = this.tickers(now);
    const data = assembleForex({
      now,
      spot: new Map(spot.map(([symbol, ticker]) => [symbol, this.bars.get(ticker) ?? []])),
      futures: new Map(futures.map(([currency, tickers]) => [currency, tickers.map(t => this.bars.get(t) ?? [])])),
      positioning: this.positioning,
      source: 'Forex',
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
    if (this.status.phase === 'error') this.status.lastError = this.status.lastError ?? 'no forex data could be loaded';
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
    const { spot, futures } = this.tickers(now);
    const wanted = [...spot.map(([, t]) => t), ...futures.flatMap(([, ts]) => ts)];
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
    } finally {
      this.busy = false;
    }
    // Forget contract months that have rolled off.
    const keep = new Set(wanted);
    for (const ticker of this.bars.keys()) if (!keep.has(ticker)) this.bars.delete(ticker);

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
    if (unreachable) this.opts.log(`Forex: ${this.status.lastError}`);
    else this.opts.log(`Forex round: ${wanted.length} series in ${((Date.now() - started) / 1000).toFixed(0)}s · ${stats.ok} ok · ${stats.throttled} throttled · ${stats.failed} failed`);
    return stats;
  }

  private async refreshPositioning(now: number, stats: RequestStats) {
    if (!this.opts.positioning || now - this.positioningAt < POSITIONING_HOURS * 60 * MIN) return;
    try {
      const found = await fetchPositioning(now, stats);
      if (found.size) {
        this.positioning = found;
        this.status.positioningWeek = [...found.values()].map(p => p.weekTo).sort().at(-1) ?? null;
      }
      this.positioningAt = now;
    } catch (e) {
      this.positioningAt = now - (POSITIONING_HOURS - 1) * 60 * MIN; // try again in an hour
      this.opts.log(`Forex: no CFTC positioning this time (${e instanceof Error ? e.message : e})`);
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
