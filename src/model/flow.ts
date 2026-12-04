import type { AssetSeries, Candle, FxPositioning, ManagedMoney, MarketData, MarketId, StrikeRow } from '../data/types';
import { sectorLabel } from '../data/universe';
import { COMMODITY_BY_SYMBOL } from '../data/commodities';

/**
 * The flow model: every asset read over a window, sorted onto a side (bullish,
 * bearish or rangebound), given a build-up (how participation moved with
 * price), five checks of conviction, levels and a zone.
 *
 * Crypto reads build-up from perpetual open interest, the same way a futures
 * board does: price and OI together.
 *
 * US stocks have no single-stock futures, so build-up comes from volume: is
 * the move happening on more or less volume than this stock usually trades by
 * this point in the session (relative volume)? Levels come from listed option
 * open interest by strike (put wall / call wall).
 *
 * Forex has no central volume at all (spot trades over the counter), so a pair
 * reads build-up the US way from the volume of its CME currency futures against
 * their usual pace for the time of the FX day. The other checks ask whether
 * hedge funds positioned the same way (the CFTC's weekly report), whether the
 * dollar agrees (for pairs that contain it), and whether the base currency is
 * moving the same way across its pairs. Levels are volume shelves.
 *
 * Commodities are futures, so they read build-up from their own volume against
 * its usual pace for the time of the CME day (no free source has intraday open
 * interest). The other checks ask whether managed money positioned the same way
 * (the CFTC's weekly report), whether the dollar moved the other way (commodities
 * are priced in dollars), and whether the sector agrees. Levels are volume shelves.
 */

export type WindowId = '24h' | '4h' | '1h' | 'day' | '15m';
export type Side = 'bullish' | 'bearish' | 'rangebound';
export type Dir = Exclude<Side, 'rangebound'>;

export interface WindowDef {
  id: WindowId;
  label: string;
  minutes: number | null; // null = the US session since the previous close
  floor: number; // smallest move, %, that counts as a direction
  confirm: WindowId; // the shorter window the "agrees" check compares with
  scope: string;
}

export const WINDOWS: Record<MarketId, WindowDef[]> = {
  crypto: [
    { id: '24h', label: '24h', minutes: 1440, floor: 1, confirm: '1h', scope: 'over the last 24 hours' },
    { id: '4h', label: '4h', minutes: 240, floor: 0.5, confirm: '1h', scope: 'over the last 4 hours' },
    { id: '1h', label: '1h', minutes: 60, floor: 0.25, confirm: '15m', scope: 'over the last hour' },
  ],
  us: [
    { id: 'day', label: 'Day', minutes: null, floor: 0.5, confirm: '1h', scope: 'since the previous close' },
    { id: '1h', label: '1h', minutes: 60, floor: 0.25, confirm: '15m', scope: 'over the last hour' },
    { id: '15m', label: '15m', minutes: 15, floor: 0.12, confirm: '1h', scope: 'over the last 15 minutes' },
  ],
  // Currencies move about a third as much as stocks, so the floors are a third as wide.
  forex: [
    { id: 'day', label: 'Day', minutes: null, floor: 0.15, confirm: '1h', scope: 'since the 17:00 New York close' },
    { id: '4h', label: '4h', minutes: 240, floor: 0.08, confirm: '1h', scope: 'over the last 4 hours' },
    { id: '1h', label: '1h', minutes: 60, floor: 0.04, confirm: '15m', scope: 'over the last hour' },
  ],
  // Commodity futures move about half as much as coins, so the floors are half as wide.
  commodities: [
    { id: 'day', label: 'Day', minutes: null, floor: 0.5, confirm: '1h', scope: 'since the previous settlement' },
    { id: '4h', label: '4h', minutes: 240, floor: 0.25, confirm: '1h', scope: 'over the last 4 hours' },
    { id: '1h', label: '1h', minutes: 60, floor: 0.12, confirm: '15m', scope: 'over the last hour' },
  ],
};

/** Windows used only as the "shorter window agrees" check, not offered on the board. */
const CHECK_ONLY: Record<MarketId, WindowDef[]> = {
  crypto: [{ id: '15m', label: '15m', minutes: 15, floor: 0.12, confirm: '1h', scope: 'over the last 15 minutes' }],
  us: [],
  forex: [{ id: '15m', label: '15m', minutes: 15, floor: 0.02, confirm: '1h', scope: 'over the last 15 minutes' }],
  commodities: [{ id: '15m', label: '15m', minutes: 15, floor: 0.06, confirm: '1h', scope: 'over the last 15 minutes' }],
};

export const windowDef = (market: MarketId, id: WindowId): WindowDef =>
  WINDOWS[market].find(w => w.id === id) ?? CHECK_ONLY[market].find(w => w.id === id) ?? WINDOWS[market][0];

export type BuildUpCode =
  | 'LONG_BUILD' | 'SHORT_COVER' | 'SHORT_BUILD' | 'LONG_UNWIND' // crypto, from OI
  | 'ACCUMULATION' | 'DRIFT_UP' | 'DISTRIBUTION' | 'DRIFT_DOWN' // US, forex and commodities, from relative volume
  | 'NEUTRAL';

export interface BuildUp {
  code: BuildUpCode;
  label: string;
  /** true: new positions / heavy volume behind the move. false: positions closing / thin volume. */
  fresh: boolean;
  dir: Dir | null;
}

export const BUILDUPS: Record<BuildUpCode, BuildUp> = {
  LONG_BUILD: { code: 'LONG_BUILD', label: 'Long build-up', fresh: true, dir: 'bullish' },
  SHORT_COVER: { code: 'SHORT_COVER', label: 'Short covering', fresh: false, dir: 'bullish' },
  SHORT_BUILD: { code: 'SHORT_BUILD', label: 'Short build-up', fresh: true, dir: 'bearish' },
  LONG_UNWIND: { code: 'LONG_UNWIND', label: 'Long unwinding', fresh: false, dir: 'bearish' },
  ACCUMULATION: { code: 'ACCUMULATION', label: 'Bought on heavy volume', fresh: true, dir: 'bullish' },
  DRIFT_UP: { code: 'DRIFT_UP', label: 'Rising on light volume', fresh: false, dir: 'bullish' },
  DISTRIBUTION: { code: 'DISTRIBUTION', label: 'Sold on heavy volume', fresh: true, dir: 'bearish' },
  DRIFT_DOWN: { code: 'DRIFT_DOWN', label: 'Falling on light volume', fresh: false, dir: 'bearish' },
  NEUTRAL: { code: 'NEUTRAL', label: 'No change in participation', fresh: false, dir: null },
};

export type CheckId = 'fresh' | 'confirm' | 'flow' | 'market' | 'sector';
export interface Check {
  id: CheckId;
  label: string;
  pass: boolean | null; // null: cannot be measured (not counted)
  note: string;
}

export interface Level {
  price: number;
  weight: number; // OI or volume at the level
  distancePct: number;
  kind: 'options' | 'volume';
}

export interface Zone {
  low: number;
  high: number;
  from: number;
  to: number;
}

export interface ProfileRow {
  price: number;
  /** options: put OI / call OI. volume: volume below / above spot split onto the matching side. */
  left: number;
  right: number;
}

export interface Point {
  t: number;
  pct: number;
}

export interface FlowAsset {
  symbol: string;
  name: string;
  sector: string;
  sectorLabel: string;
  price: number;
  base: number;
  changePct: number;
  side: Side;
  points: Point[];
  buildUp: BuildUp;
  /** crypto: OI change over the window, %. */
  oiChangePct: number | null;
  /** US: window volume against its usual pace (1 = normal). */
  rvol: number | null;
  /** Share of volume bought by takers over the window (crypto, when reported). */
  takerBuyShare: number | null;
  funding: number | null;
  oiValue: number | null;
  callPutRatio: number | null;
  checks: Check[];
  checksHeld: number;
  checksCounted: number;
  strength: number;
  rank: number | null;
  support: Level | null;
  resistance: Level | null;
  zone: Zone | null;
  profile: ProfileRow[];
  candles: Candle[]; // the window's candles, for the detail chart
  isBenchmark: boolean;
  /** Decimals to show prices with (forex); null: the usual precision for the price. */
  decimals: number | null;
  /** Forex only: where participation is read from and how hedge funds are positioned. */
  fx: FxReading | null;
  /** Commodities only: the contract read, its traded value and how managed money is positioned. */
  futures: FuturesReading | null;
}

export interface FxReading {
  /** The currencies whose CME futures volume stands in for the pair's. */
  volumeFrom: string[];
  /** CME futures traded over the window, in US dollars. */
  volumeUsd: number | null;
  positioning: FxPositioning | null;
}

export interface FuturesReading {
  /** The contract month the price is read from (GCG27) and its exchange (COMEX). */
  contract: string | null;
  venue: string | null;
  /** Futures traded over the window, in US dollars (contracts × price × contract size). */
  volumeUsd: number | null;
  managedMoney: ManagedMoney | null;
}

export interface FlowSector {
  id: string;
  label: string;
  changePct: number;
  lean: Side | 'mixed';
  bullish: number;
  bearish: number;
  rangebound: number;
  symbols: string[];
}

export interface Flow {
  market: MarketId;
  window: WindowDef;
  asOf: number;
  start: number;
  end: number;
  source: string;
  live: boolean;
  note?: string;
  benchmark: FlowAsset | null;
  assets: FlowAsset[];
  bullish: FlowAsset[];
  bearish: FlowAsset[];
  rangebound: FlowAsset[];
  sectors: FlowSector[];
  featured: { bullish: FlowAsset[]; bearish: FlowAsset[] };
}

const MIN = 60_000;
const BAR = 5 * MIN;
/** Big cards shown on each side of the board. */
const CARDS_PER_SIDE = 3;
/** How strength is mixed: 45% size of move, 35% conviction behind it, 20% checks held. */
const MIX_MOVE = 0.45;
const MIX_CONVICTION = 0.35;
const MIX_CHECKS = 0.2;

export const pctOf = (now: number, from: number) => (from > 0 ? ((now - from) / from) * 100 : 0);
const sign = (x: number | null | undefined, eps = 1e-9): -1 | 0 | 1 => (x == null || Math.abs(x) <= eps ? 0 : x > 0 ? 1 : -1);

export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Where `value` ranks among `pool`, from 0 (smallest) to 1 (largest). */
function rankIn(pool: number[], value: number): number {
  const others = pool.length - 1;
  return others > 0 ? pool.filter(x => x < value).length / others : 1;
}

/** The window's start time for a market file. */
export function windowStart(data: Pick<MarketData, 'asOf' | 'session'>, win: WindowDef): number {
  if (win.minutes == null) return data.session?.open ?? data.asOf - 390 * MIN;
  return data.asOf - win.minutes * MIN;
}

interface Slice {
  base: number;
  candles: Candle[];
  points: Point[];
}

/**
 * The candles inside [start, asOf] and the price the move is measured from:
 * the close of the bar before the window (or the US previous close for the
 * day window), else the first bar's open.
 */
export function sliceWindow(series: AssetSeries, start: number, asOf: number, usePrevClose: boolean): Slice | null {
  const all = series.candles;
  if (!all.length) return null;
  const i = all.findIndex(c => c.t >= start);
  if (i < 0) return null;
  const candles = all.slice(i).filter(c => c.t <= asOf);
  if (!candles.length) return null;
  let base: number;
  if (usePrevClose && series.prevClose && series.prevClose > 0) base = series.prevClose;
  else if (i > 0) base = all[i - 1].c;
  else base = candles[0].o;
  const points: Point[] = [{ t: candles[0].t, pct: 0 }];
  for (const c of candles) points.push({ t: c.t + BAR, pct: pctOf(c.c, base) });
  return { base, candles, points };
}

/** Value of the OI series nearest at or before t (or the first after). */
function oiAt(series: AssetSeries, t: number): number | null {
  const oi = series.oi;
  if (!oi?.length) return null;
  let best: number | null = null;
  for (const p of oi) {
    if (p.t <= t) best = p.oi;
    else break;
  }
  return best ?? oi[0].oi;
}

/**
 * Volume over [start, asOf] against what this asset usually trades over the same slots.
 * `aroundTheClock`: the slots cover a whole day (forex), so a bar from the evening before
 * still compares with its own time of day. Bars past `volumeUntil` have no volume yet and are left out.
 */
function relativeVolume(series: AssetSeries, candles: Candle[], sessionOpen: number | undefined, aroundTheClock = false): number | null {
  const avg = series.avgSlotVol;
  if (!avg?.length || sessionOpen == null || !candles.length) return null;
  let actual = 0;
  let usual = 0;
  for (const c of candles) {
    if (series.volumeUntil != null && c.t + BAR > series.volumeUntil) continue;
    let slot = Math.floor((c.t - sessionOpen) / BAR);
    if (aroundTheClock) slot = ((slot % avg.length) + avg.length) % avg.length;
    if (slot < 0 || slot >= avg.length) continue;
    actual += c.v;
    usual += avg[slot];
  }
  return usual > 0 ? actual / usual : null;
}

function buildUpOf(market: MarketId, dir: -1 | 0 | 1, oiChangePct: number | null, rvol: number | null): BuildUp {
  if (dir === 0) return BUILDUPS.NEUTRAL;
  if (market === 'crypto') {
    if (oiChangePct == null || Math.abs(oiChangePct) < 0.05) return BUILDUPS.NEUTRAL;
    if (dir > 0) return oiChangePct > 0 ? BUILDUPS.LONG_BUILD : BUILDUPS.SHORT_COVER;
    return oiChangePct > 0 ? BUILDUPS.SHORT_BUILD : BUILDUPS.LONG_UNWIND;
  }
  if (rvol == null) return BUILDUPS.NEUTRAL;
  const heavy = rvol >= 1;
  if (dir > 0) return heavy ? BUILDUPS.ACCUMULATION : BUILDUPS.DRIFT_UP;
  return heavy ? BUILDUPS.DISTRIBUTION : BUILDUPS.DRIFT_DOWN;
}

/** The heaviest option OI on each side of spot: puts below as support, calls above as resistance. */
export function optionLevels(strikes: StrikeRow[], spot: number): { support: Level | null; resistance: Level | null } {
  let support: Level | null = null;
  let resistance: Level | null = null;
  for (const [k, call, put] of strikes) {
    if (k <= spot && put > 0 && (!support || put > support.weight)) support = { price: k, weight: put, distancePct: pctOf(k, spot), kind: 'options' };
    if (k >= spot && call > 0 && (!resistance || call > resistance.weight)) resistance = { price: k, weight: call, distancePct: pctOf(k, spot), kind: 'options' };
  }
  return { support, resistance };
}

const PROFILE_BINS = 36;

/** Volume by price over the candles: [low edge, volume] buckets. */
export function volumeProfile(candles: Candle[], bins = PROFILE_BINS): { lo: number; step: number; vol: number[] } | null {
  if (candles.length < 6) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const c of candles) { lo = Math.min(lo, c.l); hi = Math.max(hi, c.h); }
  if (!(hi > lo)) return null;
  const step = (hi - lo) / bins;
  const vol = new Array<number>(bins).fill(0);
  for (const c of candles) {
    const typical = (c.h + c.l + c.c) / 3;
    const b = Math.min(bins - 1, Math.max(0, Math.floor((typical - lo) / step)));
    vol[b] += c.v * typical;
  }
  return { lo, step, vol };
}

/**
 * Volume shelves: the price bands where the most trading happened over the
 * last two sessions, below and above the price. Bands right next to the price
 * are skipped (they are "here", not a level): a shelf must be at least about
 * three typical 5-minute ranges away, and `minGapFrac` of the price (0.3% for
 * stocks and coins; currencies move less, so forex uses 0.1%).
 */
export function volumeLevels(candles: Candle[], spot: number, minGapFrac = 0.003): { support: Level | null; resistance: Level | null } {
  const vp = volumeProfile(candles);
  if (!vp) return { support: null, resistance: null };
  const ranges = candles.map(c => (c.h - c.l) / (c.c || 1)).filter(r => r > 0).sort((a, b) => a - b);
  const typicalRange = ranges.length ? ranges[Math.floor(ranges.length / 2)] : 0.002;
  const minGap = Math.max(spot * minGapFrac, spot * typicalRange * 3, vp.step);
  let support: Level | null = null;
  let resistance: Level | null = null;
  vp.vol.forEach((v, b) => {
    const mid = vp.lo + (b + 0.5) * vp.step;
    if (Math.abs(mid - spot) < minGap || v <= 0) return;
    // Only local peaks count as shelves.
    const left = vp.vol[b - 1] ?? 0;
    const right = vp.vol[b + 1] ?? 0;
    if (v < left || v < right) return;
    if (mid < spot && (!support || v > support.weight)) support = { price: mid, weight: v, distancePct: pctOf(mid, spot), kind: 'volume' };
    if (mid > spot && (!resistance || v > resistance.weight)) resistance = { price: mid, weight: v, distancePct: pctOf(mid, spot), kind: 'volume' };
  });
  return { support, resistance };
}

function profileRows(series: AssetSeries, spot: number, lookback: Candle[]): ProfileRow[] {
  const strikes = series.options?.strikes;
  if (strikes?.length) {
    const sorted = [...strikes].sort((a, b) => a[0] - b[0]);
    const below = sorted.filter(r => r[0] <= spot).slice(-6);
    const above = sorted.filter(r => r[0] > spot).slice(0, 6);
    return [...below, ...above].map(([price, call, put]) => ({ price, left: put, right: call }));
  }
  const vp = volumeProfile(lookback, 12);
  if (!vp) return [];
  return vp.vol.map((v, b) => {
    const price = vp.lo + (b + 0.5) * vp.step;
    return { price, left: price <= spot ? v : 0, right: price > spot ? v : 0 };
  });
}

/** The 15-minute stretch where the most participation was added while price moved the side's way. */
export function readZone(slice: Candle[], series: AssetSeries, dir: Dir, market: MarketId): Zone | null {
  const span = 3;
  if (slice.length < span) return null;
  const want = dir === 'bullish' ? 1 : -1;
  let best: { score: number; zone: Zone } | null = null;
  for (let end = span - 1; end < slice.length; end++) {
    const first = slice[end - span + 1];
    const last = slice[end];
    if (sign(last.c - first.o) !== want) continue;
    let score: number;
    if (market === 'crypto' && series.oi?.length) {
      const a = oiAt(series, first.t);
      const b = oiAt(series, last.t + BAR);
      if (a == null || b == null) continue;
      score = b - a;
    } else {
      score = 0;
      for (let i = end - span + 1; i <= end; i++) score += slice[i].v;
    }
    if (!(score > 0) || (best && score <= best.score)) continue;
    let low = Infinity;
    let high = -Infinity;
    for (let i = end - span + 1; i <= end; i++) { low = Math.min(low, slice[i].l); high = Math.max(high, slice[i].h); }
    best = { score, zone: { low, high, from: first.t, to: last.t + BAR } };
  }
  return best?.zone ?? null;
}

const fmtPct = (v: number | null | undefined, d = 2) =>
  v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}%`;

/** ['EUR'] → EUR; ['EUR', 'JPY'] → EUR and JPY; three or more → EUR, JPY and GBP. */
export const listWords = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** 2026-11-24 → 24 Nov */
export const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

interface Raw {
  series: AssetSeries;
  slice: Slice;
  changePct: number;
  side: Side;
  confirmPct: number | null;
  oiChangePct: number | null;
  rvol: number | null;
  takerBuyShare: number | null;
  buildUp: BuildUp;
}

export function buildFlow(data: MarketData, windowId: WindowId, opts: { symbols?: ReadonlySet<string> } = {}): Flow {
  const win = windowDef(data.market, windowId);
  const start = windowStart(data, win);
  const confirmWin = windowDef(data.market, win.confirm);
  const confirmStart = windowStart(data, confirmWin);
  const usePrev = win.minutes == null;

  const raws: Raw[] = [];
  for (const series of data.assets) {
    if (opts.symbols && !opts.symbols.has(series.symbol) && series.symbol !== data.benchmark) continue;
    const slice = sliceWindow(series, start, data.asOf, usePrev);
    if (!slice) continue;
    const last = slice.candles[slice.candles.length - 1];
    const changePct = pctOf(last.c, slice.base);
    const side: Side = Math.abs(changePct) >= win.floor ? (changePct > 0 ? 'bullish' : 'bearish') : 'rangebound';
    const cSlice = sliceWindow(series, confirmStart, data.asOf, confirmWin.minutes == null);
    const confirmPct = cSlice ? pctOf(last.c, cSlice.base) : null;

    let oiChangePct: number | null = null;
    if (series.oi?.length) {
      const a = oiAt(series, start);
      const b = series.oi[series.oi.length - 1].oi;
      if (a && a > 0) oiChangePct = pctOf(b, a);
    }
    const rvol = data.market === 'crypto' ? null : relativeVolume(series, slice.candles, data.session?.open, data.market === 'forex' || data.market === 'commodities');
    let takerBuyShare: number | null = null;
    const vol = slice.candles.reduce((s, c) => s + c.v, 0);
    // Taker split over the bars that carry it, when they cover most of the window.
    const withTaker = slice.candles.filter(c => c.tb != null);
    const takerVol = withTaker.reduce((s, c) => s + c.v, 0);
    if (vol > 0 && withTaker.length >= slice.candles.length * 0.8 && takerVol > 0) takerBuyShare = withTaker.reduce((s, c) => s + (c.tb ?? 0), 0) / takerVol;
    const buildUp = buildUpOf(data.market, sign(changePct), oiChangePct, rvol);
    raws.push({ series, slice, changePct, side, confirmPct, oiChangePct, rvol, takerBuyShare, buildUp });
  }

  // Sectors: the median move of their members. The commodities benchmark (the dollar index) is not a commodity, so it has none.
  const bySector = new Map<string, Raw[]>();
  for (const r of raws) {
    if (data.market === 'commodities' && r.series.symbol === data.benchmark) continue;
    const list = bySector.get(r.series.sector) ?? [];
    list.push(r);
    bySector.set(r.series.sector, list);
  }
  const sectors: FlowSector[] = [...bySector.entries()].map(([id, list]) => {
    const changePct = median(list.map(r => r.changePct));
    const counts = { bullish: 0, bearish: 0, rangebound: 0 };
    for (const r of list) counts[r.side]++;
    const lean: FlowSector['lean'] = Math.abs(changePct) >= win.floor / 2 ? (changePct > 0 ? 'bullish' : 'bearish') : list.length > 1 && counts.bullish && counts.bearish ? 'mixed' : 'rangebound';
    return { id, label: sectorLabel(data.market, id), changePct, lean, ...counts, symbols: list.map(r => r.series.symbol) };
  }).sort((a, b) => b.changePct - a.changePct);
  const sectorOf = new Map(sectors.map(s => [s.id, s]));

  const bench = raws.find(r => r.series.symbol === data.benchmark) ?? null;
  const calPuts = raws.map(r => cpRatio(r.series)).filter((x): x is number => x != null);
  const cpMedian = calPuts.length >= 5 ? median(calPuts) : null;

  const assets: FlowAsset[] = raws.map(r => {
    const { series, slice } = r;
    const last = slice.candles[slice.candles.length - 1];
    const spot = last.c;
    const isBenchmark = series.symbol === data.benchmark;
    const dir: Dir | null = r.side === 'rangebound' ? (r.changePct >= 0 ? 'bullish' : 'bearish') : r.side;
    const sector = sectorOf.get(series.sector);
    const sectorUsable = sector && sector.symbols.length >= 3;
    const cp = cpRatio(series);
    const forex = data.market === 'forex';
    const commodity = data.market === 'commodities';
    const checks: Check[] = [];

    // 1. Participation moved with price
    if (data.market === 'crypto') {
      checks.push({
        id: 'fresh', label: 'New positions opened with the move',
        pass: r.oiChangePct == null ? null : r.buildUp.fresh && r.buildUp.dir === dir,
        note: r.oiChangePct == null ? 'no open interest history from the venue' : `open interest ${fmtPct(r.oiChangePct)} with price ${fmtPct(r.changePct)}`,
      });
    } else if (forex) {
      checks.push({
        id: 'fresh', label: 'Heavy futures volume behind the move',
        pass: r.rvol == null ? null : r.rvol >= 1,
        note: r.rvol == null ? 'no futures volume to compare with' : `CME ${listWords(series.volumeFrom ?? [])} futures volume at ${r.rvol.toFixed(2)}× its usual pace for this time of day`,
      });
    } else if (commodity) {
      checks.push({
        id: 'fresh', label: 'Heavy futures volume behind the move',
        pass: r.rvol == null ? null : r.rvol >= 1,
        note: r.rvol == null ? (isBenchmark ? 'the dollar index has no volume of its own' : 'no volume history to compare with') : `${series.contract ?? 'futures'} volume at ${r.rvol.toFixed(2)}× its usual pace for this time of day`,
      });
    } else {
      checks.push({
        id: 'fresh', label: 'Heavy volume behind the move',
        pass: r.rvol == null ? null : r.rvol >= 1,
        note: r.rvol == null ? 'no volume history to compare with' : `volume at ${r.rvol.toFixed(2)}× its usual pace for this time of day`,
      });
    }
    // 2. The shorter window agrees
    checks.push({
      id: 'confirm', label: `The last ${confirmWin.label === '1h' ? 'hour' : confirmWin.label === '15m' ? '15 minutes' : confirmWin.label} agrees`,
      pass: r.confirmPct == null ? null : sign(r.confirmPct, 1e-6) !== 0 && (r.confirmPct > 0) === (dir === 'bullish'),
      note: r.confirmPct == null ? 'not enough bars yet' : `${fmtPct(r.confirmPct)} ${confirmWin.scope}`,
    });
    // 3. Aggressor / options flow
    if (data.market === 'crypto') {
      checks.push({
        id: 'flow', label: dir === 'bullish' ? 'Aggressive buyers lead' : 'Aggressive sellers lead',
        pass: r.takerBuyShare == null ? null : dir === 'bullish' ? r.takerBuyShare > 0.5 : r.takerBuyShare < 0.5,
        note: r.takerBuyShare == null ? 'this venue does not report taker volume' : `${(r.takerBuyShare * 100).toFixed(1)}% of volume was market buys`,
      });
    } else if (forex) {
      // Weekly and about a week old by the time it is published: the slow money, not today's.
      const pos = series.positioning;
      const score = pos?.legs.length ? pos.legs.reduce((s, l) => s + l.side * l.netChangePct, 0) : null;
      checks.push({
        id: 'flow', label: 'Hedge funds positioned the same way',
        pass: score == null ? null : dir === 'bullish' ? score > 0 : score < 0,
        note: !pos?.legs.length
          ? 'no CFTC positioning report for this pair'
          : `CFTC, week to ${shortDate(pos.weekTo)}: hedge funds' net ${pos.legs.map(l => `${l.currency} ${fmtPct(l.netChangePct, 1)}`).join(', ')} of open interest`,
      });
    } else if (commodity) {
      // Managed money: hedge funds, CTAs and commodity pools. Weekly and about a week old, like forex.
      const mm = series.managedMoney;
      checks.push({
        id: 'flow', label: 'Managed money positioned the same way',
        pass: mm == null ? null : sign(mm.netChangePct) !== 0 && (mm.netChangePct > 0) === (dir === 'bullish'),
        note: mm == null
          ? isBenchmark ? 'not in the commodities report' : COMMODITY_BY_SYMBOL[series.symbol]?.cftcNote ?? 'no CFTC positioning report for this market'
          : `CFTC, week to ${shortDate(mm.weekTo)}: managed money's net position ${fmtPct(mm.netChangePct, 1)} of open interest (now net ${mm.netPct >= 0 ? 'long' : 'short'} ${Math.abs(mm.netPct).toFixed(0)}%)`,
      });
    } else {
      checks.push({
        id: 'flow', label: 'Options traders lean the same way',
        pass: cp == null || cpMedian == null ? null : dir === 'bullish' ? cp > cpMedian : cp < cpMedian,
        note: cp == null ? 'no options volume for this name' : `call/put volume ${cp.toFixed(2)} against a board median of ${cpMedian?.toFixed(2) ?? '—'}`,
      });
    }
    // 4. The benchmark agrees. A forex pair can move against the dollar index (EURUSD) or have no dollar in it (EURJPY).
    const beta = series.benchmarkBeta ?? 1;
    checks.push({
      id: 'market', label: forex || commodity ? 'The dollar (DXY) agrees' : `${data.benchmark} moves the same way`,
      pass: isBenchmark || !bench || beta === 0 ? null : sign(bench.changePct, 1e-6) !== 0 && (bench.changePct * beta > 0) === (dir === 'bullish'),
      note: isBenchmark ? `this is the benchmark` : !bench ? `${data.benchmark} is not on the board` : beta === 0 ? (commodity ? 'a mostly US market: the dollar says little' : 'no US dollar in this pair')
        : `${data.benchmark} ${fmtPct(bench.changePct)} ${win.scope}${beta < 0 ? (commodity ? ' (priced in dollars, commodities tend to rise as the dollar falls)' : ' (this pair rises when the dollar falls)') : ''}`,
    });
    // 5. The sector agrees. Forex sectors are base currencies: is the move that currency's, across its pairs?
    checks.push({
      id: 'sector', label: forex ? `${series.sector} agrees across its pairs` : 'The sector agrees',
      pass: !sectorUsable ? null : sector!.lean === dir,
      note: !sectorUsable ? (forex ? `too few ${series.sector} pairs on the board to say` : commodity ? (isBenchmark ? 'the benchmark, not a commodity' : `too few ${(sector?.label ?? 'names in the sector').toLowerCase()} on the board to say`) : 'too few names in the sector to say')
        : `${forex ? `${series.sector} pairs` : sector!.label} median ${fmtPct(sector!.changePct)}`,
    });

    const counted = checks.filter(c => c.pass != null);
    const held = counted.filter(c => c.pass).length;

    const lookback = series.candles.filter(c => c.t > data.asOf - 2 * 1440 * MIN);
    const levels = series.options?.strikes?.length ? optionLevels(series.options.strikes, spot) : volumeLevels(lookback, spot, forex ? 0.001 : undefined);
    const zone = r.side === 'rangebound' ? null : readZone(slice.candles, series, r.side, data.market);
    const fx: FxReading | null = forex
      ? {
          volumeFrom: series.volumeFrom ?? [],
          volumeUsd: series.volumeFrom?.length ? slice.candles.filter(c => series.volumeUntil == null || c.t + BAR <= series.volumeUntil).reduce((s, c) => s + c.v, 0) : null,
          positioning: series.positioning ?? null,
        }
      : null;
    const futures: FuturesReading | null = commodity
      ? {
          contract: series.contract ?? null,
          venue: series.venue ?? null,
          volumeUsd: series.multiplier ? slice.candles.reduce((s, c) => s + c.v * c.c * series.multiplier!, 0) : null,
          managedMoney: series.managedMoney ?? null,
        }
      : null;

    return {
      symbol: series.symbol,
      name: series.name,
      sector: series.sector,
      sectorLabel: sector?.label ?? sectorLabel(data.market, series.sector),
      price: spot,
      base: slice.base,
      changePct: r.changePct,
      side: r.side,
      points: slice.points,
      buildUp: r.buildUp,
      oiChangePct: r.oiChangePct,
      rvol: r.rvol,
      takerBuyShare: r.takerBuyShare,
      funding: series.funding ?? null,
      oiValue: series.oiUsd ?? null,
      callPutRatio: cp,
      checks,
      checksHeld: held,
      checksCounted: counted.length,
      strength: 0,
      rank: null,
      support: levels.support,
      resistance: levels.resistance,
      zone,
      profile: profileRows(series, spot, lookback),
      candles: slice.candles,
      isBenchmark,
      decimals: series.decimals ?? null,
      fx,
      futures,
    };
  });

  // Strength within each side: the move, the participation behind it, the checks.
  for (const side of ['bullish', 'bearish'] as const) {
    const list = assets.filter(a => a.side === side);
    const moves = list.map(a => Math.abs(a.changePct));
    const convs = list.map(conviction);
    for (const a of list) {
      const held = a.checksCounted ? a.checksHeld / a.checksCounted : 0;
      a.strength = MIX_MOVE * rankIn(moves, Math.abs(a.changePct)) + MIX_CONVICTION * rankIn(convs, conviction(a)) + MIX_CHECKS * held;
    }
    list.sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct)).forEach((a, i) => { a.rank = i + 1; });
  }

  const sideList = (side: Side) => assets.filter(a => a.side === side).sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));
  const bullish = sideList('bullish');
  const bearish = sideList('bearish');
  const rangebound = sideList('rangebound');
  const pick = (list: FlowAsset[]) => [...list].filter(a => !a.isBenchmark).sort((a, b) => b.strength - a.strength).slice(0, CARDS_PER_SIDE);

  return {
    market: data.market,
    window: win,
    asOf: data.asOf,
    start,
    // The day window spans the whole session (US), FX day (forex) or CME day (commodities), so the lines grow across it.
    end: data.session && (data.market === 'us' || ((data.market === 'forex' || data.market === 'commodities') && win.minutes == null)) ? Math.max(data.session.close, data.asOf) : data.asOf,
    source: data.source,
    live: data.live,
    note: data.note,
    benchmark: assets.find(a => a.isBenchmark) ?? null,
    assets,
    bullish,
    bearish,
    rangebound,
    sectors,
    featured: { bullish: pick(bullish), bearish: pick(bearish) },
  };
}

function cpRatio(series: AssetSeries): number | null {
  const o = series.options;
  if (!o || o.callVol == null || o.putVol == null || !(o.putVol > 0)) return null;
  return o.callVol / o.putVol;
}

/** How much participation moved with the side: fresh in full, closing at half. */
function conviction(a: FlowAsset): number {
  if (a.oiChangePct != null) return a.buildUp.fresh ? Math.max(a.oiChangePct, 0) : Math.abs(a.oiChangePct) / 2;
  if (a.rvol != null) return a.buildUp.fresh ? a.rvol : a.rvol / 2;
  return 0;
}
