import type { AssetSeries, Candle, ManagedMoney, MarketData } from '../../src/data/types';
import { CMD_BENCHMARK, COMMODITIES, contractName } from '../../src/data/commodities';
import { BAR, cmeSessionOf, fxDateOf, nyDate } from '../../src/data/time';
import { fxDays, usualPace } from '../forex/assemble';

/**
 * Turns what the server has collected into the commodities market file the board reads:
 *
 *  - each commodity's 5-minute bars for the CME day shown (18:00 to 17:00 New York) and the day
 *    before (for levels), from the contract month that traded more the day before;
 *  - on every bar, the volume of the busier of its two nearest months, so the roll from one month
 *    to the next does not look like a collapse in trading;
 *  - the previous day's settlement, the official close the day's move is measured from;
 *  - the usual volume of each 5-minute slot of the CME day (for relative volume);
 *  - managed money's latest weekly positioning (CFTC);
 *  - the dollar index, as the benchmark.
 *
 * Nothing trades between 17:00 and 18:00 New York, so bars split into CME days exactly as they
 * split into FX days (`fxDays`), each day named by the date it closes on.
 */
const POSITIONING_MAX_AGE_DAYS = 21;

export interface ContractBars {
  /** Yahoo ticker, e.g. GCG27.CMX. */
  ticker: string;
  /** 5-minute bars, oldest first. */
  bars: Candle[];
  /** Daily bars: the close of each finished day is the settlement. */
  daily?: Candle[];
}

export interface CommoditiesInput {
  now: number;
  /** By board symbol: the two nearest contract months, nearest first. */
  contracts: Map<string, ContractBars[]>;
  /** The dollar index's 5-minute bars. */
  dxy: Candle[];
  managedMoney: Map<string, ManagedMoney> | null;
  source?: string;
  note?: string;
}

/** The settlement of a contract on a date: the close of its daily bar for that New York date, finished before `before`. */
export function settlementOn(daily: Candle[] | undefined, date: string, before: number): number | null {
  if (!daily?.length) return null;
  for (let i = daily.length - 1; i >= 0; i--) {
    const d = daily[i];
    if (d.t < before && nyDate(d.t).date === date) return d.c;
  }
  return null;
}

const volumeOf = (bars: Candle[] | undefined) => (bars ?? []).reduce((s, b) => s + b.v, 0);

export function assembleCommodities(input: CommoditiesInput): MarketData | null {
  const { now } = input;

  // The day shown is the latest CME day any contract has bars for.
  let latest = 0;
  for (const months of input.contracts.values()) {
    for (const m of months) {
      for (let i = m.bars.length - 1; i >= 0; i--) {
        if (fxDateOf(m.bars[i].t)) { latest = Math.max(latest, m.bars[i].t); break; }
      }
    }
  }
  if (!latest) return null;
  const sessionDate = fxDateOf(latest)!;
  const session = cmeSessionOf(sessionDate);
  const marketOpen = now >= session.open && now < session.close && fxDateOf(now) === sessionDate;

  const assets: AssetSeries[] = [];
  let lastBarEnd = 0;
  for (const c of COMMODITIES) {
    const months = (input.contracts.get(c.symbol) ?? []).filter(m => m.bars.length).map(m => {
      const days = fxDays(m.bars);
      return { ...m, days, byDate: new Map(days.map(d => [d.date, d.bars])) };
    });
    if (!months.length) continue;
    const priorDates = [...new Set(months.flatMap(m => m.days.map(d => d.date)).filter(d => d < sessionDate))].sort();
    const prevDate = priorDates[priorDates.length - 1];
    if (!prevDate) continue;

    // The price comes from the month that traded more on the previous day, so the line stays on one
    // contract all day; if that month has not traded today yet, the other one.
    const ranked = [...months].sort((a, b) => volumeOf(b.byDate.get(prevDate)) - volumeOf(a.byDate.get(prevDate)));
    const lead = ranked.find(m => m.byDate.has(sessionDate));
    if (!lead) continue; // not open yet today (grains, softs and livestock open later in the CME day)
    const today = lead.byDate.get(sessionDate)!;
    const prev = lead.days.filter(d => d.date < sessionDate).at(-1);
    if (!prev) continue;

    // The volume: whichever month traded more in each bar.
    const byBar = new Map<number, number>();
    for (const m of months) for (const b of m.bars) if (b.v > (byBar.get(b.t) ?? 0)) byBar.set(b.t, b.v);
    const volAt = (t: number) => byBar.get(t) ?? 0;

    const tidy = (x: number) => +x.toFixed(c.decimals + 1);
    const candles = [...prev.bars, ...today].map(b => ({ t: b.t, o: tidy(b.o), h: tidy(b.h), l: tidy(b.l), c: tidy(b.c), v: Math.round(volAt(b.t)) }));
    lastBarEnd = Math.max(lastBarEnd, today[today.length - 1].t + BAR);

    assets.push({
      symbol: c.symbol,
      name: c.name,
      sector: c.sector,
      group: c.group,
      candles,
      // The official settlement when Yahoo has it, else the last trade of the day before.
      prevClose: tidy(settlementOn(lead.daily, prev.date, session.open) ?? prev.bars[prev.bars.length - 1].c),
      avgSlotVol: usualPace(priorDates, volAt, cmeSessionOf),
      decimals: c.decimals,
      benchmarkBeta: c.dollarBeta,
      contract: contractName(lead.ticker),
      venue: c.venue,
      multiplier: c.multiplier,
      managedMoney: recent(input.managedMoney?.get(c.symbol), session.close),
    });
  }
  if (!assets.length) return null;

  // The benchmark: the dollar index, measured from its last bar of the day before. It has no volume of its own.
  const dxyDays = fxDays(input.dxy);
  const di = dxyDays.findIndex(d => d.date === sessionDate);
  if (di >= 1) {
    const prev = dxyDays[di - 1].bars;
    const tidy = (x: number) => +x.toFixed(4);
    assets.unshift({
      symbol: CMD_BENCHMARK,
      name: 'US dollar index',
      sector: 'dollar',
      group: 'index',
      candles: [...prev, ...dxyDays[di].bars].map(b => ({ t: b.t, o: tidy(b.o), h: tidy(b.h), l: tidy(b.l), c: tidy(b.c), v: 0 })),
      prevClose: tidy(prev[prev.length - 1].c),
      decimals: 3,
    });
  }

  return {
    market: 'commodities',
    source: input.source ?? 'Commodities',
    note: input.note,
    live: marketOpen,
    marketOpen,
    asOf: Math.min(lastBarEnd, session.close, Math.max(now, session.open)),
    session,
    sessionDate,
    benchmark: CMD_BENCHMARK,
    assets,
  };
}

function recent(mm: ManagedMoney | undefined, at: number): ManagedMoney | null {
  if (!mm || at - Date.parse(`${mm.weekTo}T00:00:00Z`) > POSITIONING_MAX_AGE_DAYS * 86_400_000) return null;
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return { weekTo: mm.weekTo, netChangePct: round(mm.netChangePct), netPct: round(mm.netPct) };
}
