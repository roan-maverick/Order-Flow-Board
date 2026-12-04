import type { AssetSeries, Candle, FxPositioning, MarketData } from '../../src/data/types';
import { benchmarkBeta, FX_BENCHMARK, FX_CURRENCIES, FX_PAIRS, positioningLegs, volumeLegs } from '../../src/data/forex';
import { BAR, FX_SLOTS, fxDateOf, fxSessionOf } from '../../src/data/time';
import { median } from '../../src/model/flow';
import type { CurrencyPositioning } from './cftc';

/**
 * Turns what the server has collected into the forex market file the board reads:
 *
 *  - each pair's spot bars for the FX day shown and the day before (for levels),
 *    measured from the 17:00 New York close;
 *  - on every bar, the CME futures volume of the pair's currencies, in US dollars
 *    (spot FX has no central volume of its own);
 *  - the usual futures volume of each 5-minute slot of the FX day (for relative volume);
 *  - hedge funds' latest weekly positioning in those currencies (CFTC).
 */
const PRIOR_DAYS_FOR_VOLUME = 4;
const POSITIONING_MAX_AGE_DAYS = 21;

export interface ForexInput {
  now: number;
  /** Spot bars by pair symbol (DXY included), oldest first. */
  spot: Map<string, Candle[]>;
  /** Futures bars by currency: one list per contract month (the front month and the next). */
  futures: Map<string, Candle[][]>;
  positioning: Map<string, CurrencyPositioning> | null;
  source?: string;
  note?: string;
}

interface CurrencyVolume {
  /** US dollars traded per 5-minute bar start. */
  byBar: Map<number, number>;
  /** Volume is known up to here (CME futures come about 10 minutes after spot). */
  until: number;
}

/**
 * A currency's futures volume in US dollars per 5-minute bar: the busier of its contract months,
 * bar by bar. Around the quarterly roll the trading moves from one month to the next; taking the
 * busier one follows it without counting a calendar spread twice.
 */
export function futuresVolume(currency: string, contracts: Candle[][]): CurrencyVolume | null {
  const size = FX_CURRENCIES[currency]?.future?.size;
  if (!size) return null;
  const byBar = new Map<number, number>();
  let until = 0;
  for (const bars of contracts) {
    if (!bars.length) continue;
    until = Math.max(until, bars[bars.length - 1].t + BAR);
    for (const c of bars) {
      const usd = c.v * size * c.c; // futures are quoted in US dollars per unit of the currency
      if (usd > (byBar.get(c.t) ?? 0)) byBar.set(c.t, usd);
    }
  }
  return byBar.size ? { byBar, until } : null;
}

/** The FX day turns on the hour (17:00 New York), so every bar in a clock hour shares its date: work it out once per hour. */
const HOUR = 3_600_000;
const fxDateByHour = new Map<number, string | null>();
function fxDateOfBar(t: number): string | null {
  const hour = Math.floor(t / HOUR);
  let date = fxDateByHour.get(hour);
  if (date === undefined) {
    if (fxDateByHour.size > 20_000) fxDateByHour.clear();
    date = fxDateOf(hour * HOUR);
    fxDateByHour.set(hour, date);
  }
  return date;
}

/** Splits bars into FX days (17:00 to 17:00 New York), oldest first. Weekend bars are dropped. */
export function fxDays(bars: Candle[]): Array<{ date: string; bars: Candle[] }> {
  const out: Array<{ date: string; bars: Candle[] }> = [];
  for (const c of bars) {
    const date = fxDateOfBar(c.t);
    if (!date) continue;
    const last = out[out.length - 1];
    if (last && last.date === date) last.bars.push(c);
    else out.push({ date, bars: [c] });
  }
  return out;
}

export function assembleForex(input: ForexInput): MarketData | null {
  const { now } = input;
  const volume = new Map<string, CurrencyVolume>();
  for (const [currency, contracts] of input.futures) {
    const v = futuresVolume(currency, contracts);
    if (v) volume.set(currency, v);
  }

  // The day shown is the latest FX day any pair has bars for.
  let latest = 0;
  for (const bars of input.spot.values()) {
    for (let i = bars.length - 1; i >= 0; i--) {
      if (fxDateOfBar(bars[i].t)) { latest = Math.max(latest, bars[i].t); break; }
    }
  }
  if (!latest) return null;
  const sessionDate = fxDateOf(latest)!;
  const session = fxSessionOf(sessionDate);
  const marketOpen = now >= session.open && now < session.close && fxDateOf(now) === sessionDate;

  const assets: AssetSeries[] = [];
  let lastBarEnd = 0;
  for (const pair of FX_PAIRS) {
    const bars = input.spot.get(pair.symbol);
    if (!bars?.length) continue;
    const days = fxDays(bars);
    const todayIdx = days.findIndex(d => d.date === sessionDate);
    if (todayIdx < 1) continue; // no bars today yet, or no previous day to measure from
    const today = days[todayIdx];
    const prior = days.slice(0, todayIdx);
    const prev = prior[prior.length - 1];

    const legs = volumeLegs(pair).filter(c => volume.has(c));
    const volAt = (t: number) => legs.reduce((s, c) => s + (volume.get(c)!.byBar.get(t) ?? 0), 0);
    let avgSlotVol: number[] | undefined;
    let volumeUntil: number | null = null;
    if (legs.length) {
      volumeUntil = Math.min(...legs.map(c => volume.get(c)!.until));
      avgSlotVol = usualPace(prior.map(d => d.date), volAt);
    }

    const tidy = (x: number) => +x.toFixed(pair.decimals + 1);
    const candles = [...prev.bars, ...today.bars].map(c => ({ t: c.t, o: tidy(c.o), h: tidy(c.h), l: tidy(c.l), c: tidy(c.c), v: legs.length ? Math.round(volAt(c.t)) : 0 }));
    lastBarEnd = Math.max(lastBarEnd, today.bars[today.bars.length - 1].t + BAR);

    assets.push({
      symbol: pair.symbol,
      name: pair.name,
      sector: pair.base,
      group: pair.group,
      candles,
      prevClose: tidy(prev.bars[prev.bars.length - 1].c),
      avgSlotVol,
      decimals: pair.decimals,
      benchmarkBeta: benchmarkBeta(pair),
      volumeFrom: legs,
      volumeUntil,
      positioning: positioningOf(pair, input.positioning, session.close),
    });
  }
  if (!assets.length) return null;
  return {
    market: 'forex',
    source: input.source ?? 'Forex',
    note: input.note,
    live: marketOpen,
    marketOpen,
    asOf: Math.min(lastBarEnd, session.close, Math.max(now, session.open)),
    session,
    sessionDate,
    benchmark: FX_BENCHMARK,
    assets,
  };
}

/**
 * The usual futures volume of each 5-minute slot of the FX day (or, given `sessionOf`, the CME day),
 * over the last four ordinary days.
 * A holiday or half day (under half a typical day's volume) is left out: it would make every
 * day after it look heavy.
 */
export function usualPace(priorDates: string[], volAt: (t: number) => number, sessionOf: (date: string) => { open: number; close: number } = fxSessionOf): number[] | undefined {
  const days = priorDates.slice(-(PRIOR_DAYS_FOR_VOLUME + 2)).map(date => {
    const { open, close } = sessionOf(date);
    const slots = new Array<number>(FX_SLOTS).fill(0);
    for (let s = 0; s < FX_SLOTS; s++) {
      const t = open + s * BAR;
      if (t >= close) break; // a 23-hour day when the clocks change
      slots[s] = volAt(t);
    }
    return { slots, total: slots.reduce((a, b) => a + b, 0) };
  });
  const typical = median(days.map(d => d.total).filter(t => t > 0));
  const usable = days.filter(d => d.total > 0 && d.total >= typical / 2).slice(-PRIOR_DAYS_FOR_VOLUME);
  if (!usable.length) return undefined;
  return Array.from({ length: FX_SLOTS }, (_, s) => Math.round(usable.reduce((sum, d) => sum + d.slots[s], 0) / usable.length));
}

function positioningOf(pair: (typeof FX_PAIRS)[number], all: Map<string, CurrencyPositioning> | null, at: number): FxPositioning | null {
  if (!all) return null;
  const legs = positioningLegs(pair);
  const found = legs.map(l => ({ ...l, p: all.get(l.currency) }));
  if (!found.length || found.some(l => !l.p || at - Date.parse(`${l.p.weekTo}T00:00:00Z`) > POSITIONING_MAX_AGE_DAYS * 86_400_000)) return null;
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return {
    weekTo: found.map(l => l.p!.weekTo).sort()[0],
    legs: found.map(l => ({ currency: l.currency, side: l.side, netChangePct: round(l.p!.netChangePct), netPct: round(l.p!.netPct) })),
  };
}
