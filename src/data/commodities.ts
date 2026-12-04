import type { SectorDef } from './universe';

/**
 * Who is on the commodities board, and where each one is read from.
 *
 * Commodities are futures-native: the price and the volume are the contract's own, every five
 * minutes, from the exchange (COMEX, NYMEX, CBOT, CME, ICE US) by way of Yahoo Finance. The board
 * reads the two nearest contract months: the price from whichever traded more the day before, the
 * volume from the busier of the two bar by bar, so the roll from one month to the next never looks
 * like a collapse in trading. The CFTC's weekly report says how managed money (hedge funds, CTAs)
 * is positioned in each market.
 *
 * Symbols are plain names (GOLD, WTI, CORN). The exchange's root (GC, CL, ZC), Yahoo's tickers
 * (GC=F, GCG27.CMX) and a few common names (XAU, CRUDE) are accepted too.
 */

export type CommoditySector = 'metals' | 'energy' | 'grains' | 'softs' | 'livestock';

export interface Commodity {
  symbol: string;
  name: string;
  /** The exchange's root symbol (GC for gold). */
  root: string;
  /** Yahoo's suffix for the exchange. */
  exchange: 'CMX' | 'NYM' | 'CBT' | 'NYB' | 'CME';
  /** The exchange, as people say it. */
  venue: string;
  sector: CommoditySector;
  group: 'major' | 'other';
  /** Contract months read, as month codes (F Jan … Z Dec): the ones that trade, not every listed month. */
  months: string;
  /**
   * When to stop reading a month: [months from the contract month, day of that month]. Close to the
   * exchange's last trading day (holidays aside); trading has moved to the next month by then anyway.
   */
  lastDay: [offset: number, day: number];
  /** US dollars per contract for one unit of the quoted price (gold: 100 ounces; corn, quoted in cents: 50). */
  multiplier: number;
  decimals: number;
  /** CFTC contract market code, for the weekly managed-money report. */
  cftc?: string;
  /** Why there is no CFTC reading, when there is none. */
  cftcNote?: string;
  /** Trading hours on a normal day, New York time; a span past midnight starts the evening before. */
  hours: Array<[open: string, close: string]>;
  /** -1: priced in dollars and traded worldwide, it tends to rise as the dollar falls. 0: a mostly US market. */
  dollarBeta: -1 | 0;
  aliases: string[];
}

export const CMD_BENCHMARK = 'DXY';
export const DXY_TICKER = 'DX-Y.NYB';

const GLOBEX: Commodity['hours'] = [['18:00', '17:00']];
const CBOT_GRAINS: Commodity['hours'] = [['20:00', '08:45'], ['09:30', '14:20']];
const CME_LIVESTOCK: Commodity['hours'] = [['09:30', '14:05']];

export const COMMODITIES: Commodity[] = [
  // Metals
  { symbol: 'GOLD', name: 'Gold', root: 'GC', exchange: 'CMX', venue: 'COMEX', sector: 'metals', group: 'major', months: 'GJMQVZ', lastDay: [0, 26], multiplier: 100, decimals: 1, cftc: '088691', hours: GLOBEX, dollarBeta: -1, aliases: ['XAU', 'XAUUSD'] },
  { symbol: 'SILVER', name: 'Silver', root: 'SI', exchange: 'CMX', venue: 'COMEX', sector: 'metals', group: 'major', months: 'HKNUZ', lastDay: [0, 26], multiplier: 5000, decimals: 3, cftc: '084691', hours: GLOBEX, dollarBeta: -1, aliases: ['XAG', 'XAGUSD'] },
  { symbol: 'COPPER', name: 'Copper', root: 'HG', exchange: 'CMX', venue: 'COMEX', sector: 'metals', group: 'major', months: 'HKNUZ', lastDay: [0, 26], multiplier: 25_000, decimals: 4, cftc: '085692', hours: GLOBEX, dollarBeta: -1, aliases: [] },
  { symbol: 'PLAT', name: 'Platinum', root: 'PL', exchange: 'NYM', venue: 'NYMEX', sector: 'metals', group: 'other', months: 'FJNV', lastDay: [0, 26], multiplier: 50, decimals: 1, cftc: '076651', hours: GLOBEX, dollarBeta: -1, aliases: ['PLATINUM', 'XPT', 'XPTUSD'] },
  { symbol: 'PALL', name: 'Palladium', root: 'PA', exchange: 'NYM', venue: 'NYMEX', sector: 'metals', group: 'other', months: 'HMUZ', lastDay: [0, 26], multiplier: 100, decimals: 1, cftc: '075651', hours: GLOBEX, dollarBeta: -1, aliases: ['PALLADIUM', 'XPD', 'XPDUSD'] },
  // Energy
  { symbol: 'WTI', name: 'WTI crude oil', root: 'CL', exchange: 'NYM', venue: 'NYMEX', sector: 'energy', group: 'major', months: 'FGHJKMNQUVXZ', lastDay: [-1, 19], multiplier: 1000, decimals: 2, cftc: '067651', hours: GLOBEX, dollarBeta: -1, aliases: ['CRUDE', 'CRUDEOIL', 'OIL', 'USOIL', 'WTICRUDE'] },
  {
    symbol: 'BRENT', name: 'Brent crude oil', root: 'BZ', exchange: 'NYM', venue: 'NYMEX', sector: 'energy', group: 'major', months: 'FGHJKMNQUVXZ', lastDay: [-2, 28], multiplier: 1000, decimals: 2,
    cftcNote: 'Brent trades mainly on ICE Futures Europe, which the CFTC does not report', hours: GLOBEX, dollarBeta: -1, aliases: ['UKOIL', 'BRENTCRUDE'],
  },
  { symbol: 'NATGAS', name: 'Natural gas (Henry Hub)', root: 'NG', exchange: 'NYM', venue: 'NYMEX', sector: 'energy', group: 'major', months: 'FGHJKMNQUVXZ', lastDay: [-1, 25], multiplier: 10_000, decimals: 3, cftc: '023651', hours: GLOBEX, dollarBeta: -1, aliases: ['NATURALGAS'] },
  { symbol: 'RBOB', name: 'Gasoline (RBOB)', root: 'RB', exchange: 'NYM', venue: 'NYMEX', sector: 'energy', group: 'other', months: 'FGHJKMNQUVXZ', lastDay: [-1, 28], multiplier: 42_000, decimals: 4, cftc: '111659', hours: GLOBEX, dollarBeta: -1, aliases: ['GASOLINE'] },
  { symbol: 'HEATOIL', name: 'Heating oil (NY Harbor ULSD)', root: 'HO', exchange: 'NYM', venue: 'NYMEX', sector: 'energy', group: 'other', months: 'FGHJKMNQUVXZ', lastDay: [-1, 28], multiplier: 42_000, decimals: 4, cftc: '022651', hours: GLOBEX, dollarBeta: -1, aliases: ['HEATINGOIL', 'ULSD', 'DIESEL'] },
  // Grains (quoted in US cents per bushel, soybean meal in dollars per short ton, soybean oil in cents per pound)
  { symbol: 'CORN', name: 'Corn', root: 'ZC', exchange: 'CBT', venue: 'CBOT', sector: 'grains', group: 'major', months: 'HKNUZ', lastDay: [0, 13], multiplier: 50, decimals: 2, cftc: '002602', hours: CBOT_GRAINS, dollarBeta: -1, aliases: [] },
  { symbol: 'WHEAT', name: 'Wheat (Chicago SRW)', root: 'ZW', exchange: 'CBT', venue: 'CBOT', sector: 'grains', group: 'major', months: 'HKNUZ', lastDay: [0, 13], multiplier: 50, decimals: 2, cftc: '001602', hours: CBOT_GRAINS, dollarBeta: -1, aliases: [] },
  { symbol: 'SOYBEAN', name: 'Soybeans', root: 'ZS', exchange: 'CBT', venue: 'CBOT', sector: 'grains', group: 'major', months: 'FHKNQUX', lastDay: [0, 13], multiplier: 50, decimals: 2, cftc: '005602', hours: CBOT_GRAINS, dollarBeta: -1, aliases: ['SOYBEANS', 'SOY', 'BEANS'] },
  { symbol: 'SOYMEAL', name: 'Soybean meal', root: 'ZM', exchange: 'CBT', venue: 'CBOT', sector: 'grains', group: 'other', months: 'FHKNQUVZ', lastDay: [0, 13], multiplier: 100, decimals: 1, cftc: '026603', hours: CBOT_GRAINS, dollarBeta: -1, aliases: ['SOYBEANMEAL', 'MEAL'] },
  { symbol: 'SOYOIL', name: 'Soybean oil', root: 'ZL', exchange: 'CBT', venue: 'CBOT', sector: 'grains', group: 'other', months: 'FHKNQUVZ', lastDay: [0, 13], multiplier: 600, decimals: 2, cftc: '007601', hours: CBOT_GRAINS, dollarBeta: -1, aliases: ['SOYBEANOIL', 'BEANOIL'] },
  // Softs (ICE Futures U.S.; cents per pound, cocoa in dollars per tonne)
  { symbol: 'COFFEE', name: 'Coffee (arabica)', root: 'KC', exchange: 'NYB', venue: 'ICE US', sector: 'softs', group: 'other', months: 'HKNUZ', lastDay: [0, 18], multiplier: 375, decimals: 2, cftc: '083731', hours: [['04:15', '13:30']], dollarBeta: -1, aliases: ['ARABICA'] },
  { symbol: 'SUGAR', name: 'Sugar No. 11', root: 'SB', exchange: 'NYB', venue: 'ICE US', sector: 'softs', group: 'other', months: 'HKNV', lastDay: [-1, 28], multiplier: 1120, decimals: 2, cftc: '080732', hours: [['03:30', '13:00']], dollarBeta: -1, aliases: ['SUGAR11'] },
  { symbol: 'COCOA', name: 'Cocoa', root: 'CC', exchange: 'NYB', venue: 'ICE US', sector: 'softs', group: 'other', months: 'HKNUZ', lastDay: [0, 14], multiplier: 10, decimals: 0, cftc: '073732', hours: [['04:45', '13:30']], dollarBeta: -1, aliases: [] },
  { symbol: 'COTTON', name: 'Cotton No. 2', root: 'CT', exchange: 'NYB', venue: 'ICE US', sector: 'softs', group: 'other', months: 'HKNVZ', lastDay: [0, 6], multiplier: 500, decimals: 2, cftc: '033661', hours: [['21:00', '14:20']], dollarBeta: -1, aliases: [] },
  // Livestock (CME; cents per pound)
  { symbol: 'CATTLE', name: 'Live cattle', root: 'LE', exchange: 'CME', venue: 'CME', sector: 'livestock', group: 'other', months: 'GJMQVZ', lastDay: [0, 28], multiplier: 400, decimals: 3, cftc: '057642', hours: CME_LIVESTOCK, dollarBeta: 0, aliases: ['LIVECATTLE'] },
  { symbol: 'FEEDER', name: 'Feeder cattle', root: 'GF', exchange: 'CME', venue: 'CME', sector: 'livestock', group: 'other', months: 'FHJKQUVX', lastDay: [0, 24], multiplier: 500, decimals: 3, cftc: '061641', hours: CME_LIVESTOCK, dollarBeta: 0, aliases: ['FEEDERCATTLE'] },
  { symbol: 'HOGS', name: 'Lean hogs', root: 'HE', exchange: 'CME', venue: 'CME', sector: 'livestock', group: 'other', months: 'GJKMNQVZ', lastDay: [0, 12], multiplier: 400, decimals: 3, cftc: '054642', hours: CME_LIVESTOCK, dollarBeta: 0, aliases: ['LEANHOGS', 'HOG'] },
];

export const COMMODITY_BY_SYMBOL: Record<string, Commodity> = Object.fromEntries(COMMODITIES.map(c => [c.symbol, c]));

export const COMMODITY_SECTORS: SectorDef[] = [
  { id: 'metals', label: 'Metals' },
  { id: 'energy', label: 'Energy' },
  { id: 'grains', label: 'Grains' },
  { id: 'softs', label: 'Softs' },
  { id: 'livestock', label: 'Livestock' },
  { id: 'dollar', label: 'US dollar' },
];

/* ---------------------------------------------------------------- names people use */

const MONTH_CODES = 'FGHJKMNQUVXZ';
const ALIASES = new Map<string, string>();
for (const c of COMMODITIES) for (const a of [c.symbol, c.root, ...c.aliases]) ALIASES.set(a, c.symbol);
ALIASES.set('DXY', CMD_BENCHMARK);
ALIASES.set('USDX', CMD_BENCHMARK);

/** The board's symbol for however a commodity is written: GOLD, gold, GC, GC=F, GCG27.CMX, XAU/USD, crude oil. Null when unknown. */
export function commoditySymbol(input: string): string | null {
  const s = input.trim().toUpperCase();
  const ticker = /^([A-Z]{2})(=F|[FGHJKMNQUVXZ]\d{2}(\.[A-Z]{3})?)$/.exec(s); // GC=F, GCG27, GCG27.CMX
  if (ticker && ALIASES.has(ticker[1])) return ALIASES.get(ticker[1])!;
  if (s === 'DX-Y.NYB') return CMD_BENCHMARK;
  return ALIASES.get(s.replace(/[^A-Z0-9]/g, '')) ?? null;
}

/* ---------------------------------------------------------------- contract months */

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

/** The day to stop reading a contract month (year y, month m from 0). */
export function lastReadDay(c: Commodity, y: number, m: number): string {
  const [offset, day] = c.lastDay;
  const first = new Date(Date.UTC(y, m + offset, 1));
  const daysIn = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return iso(first.getUTCFullYear(), first.getUTCMonth(), Math.min(day, daysIn));
}

/** The two nearest contract months still trading, as Yahoo tickers (on 4 Dec 2026, gold: GCZ26.CMX and GCG27.CMX). */
export function contractTickers(c: Commodity, now: number): [string, string] {
  const today = new Date(now).toISOString().slice(0, 10);
  const start = new Date(now);
  const out: string[] = [];
  for (let i = 0; out.length < 2 && i < 36; i++) {
    const y = start.getUTCFullYear() + Math.floor((start.getUTCMonth() + i) / 12);
    const m = (start.getUTCMonth() + i) % 12;
    if (!c.months.includes(MONTH_CODES[m])) continue;
    if (lastReadDay(c, y, m) <= today) continue;
    out.push(`${c.root}${MONTH_CODES[m]}${String(y % 100).padStart(2, '0')}.${c.exchange}`);
  }
  return [out[0], out[1]];
}

/** GCG27.CMX → GCG27, the contract as the exchange writes it. */
export const contractName = (ticker: string) => ticker.replace(/\.[A-Z]+$/, '');

/* ---------------------------------------------------------------- trading hours */

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** Whether the market trades in each 5-minute slot of the CME day (slot 0 = 18:00 New York), on a normal day. */
export function tradingSlots(c: Commodity, slots = 288): boolean[] {
  return Array.from({ length: slots }, (_, s) => {
    const clock = (18 * 60 + s * 5) % 1440;
    return c.hours.some(([open, close]) => {
      const a = minutesOf(open);
      const b = minutesOf(close);
      return a < b ? clock >= a && clock < b : clock >= a || clock < b;
    });
  });
}

/** When a market first opens in the CME day, New York time (gold 18:00, corn 20:00, cattle 09:30). */
export const opensAt = (c: Commodity) => c.hours[0][0];
