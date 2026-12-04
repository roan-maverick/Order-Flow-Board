import type { SectorDef } from './universe';

/**
 * Who is on the forex board, and where each currency's participation is read from.
 *
 * Spot FX trades over the counter, so no one sees its total volume or open interest. The
 * nearest thing to "real money behind the move" that is free and public is the CME currency
 * futures: exchange-traded, with volume every five minutes. Each pair borrows the futures volume
 * of its currencies (EURUSD: the euro future; EURJPY: the euro and yen futures together), and
 * the CFTC's weekly report says how hedge funds are positioned in each of those futures.
 *
 * Sectors group pairs by their base currency, so a sector's median move reads how strong that
 * currency is across its pairs (a currency-strength meter).
 */

export interface FxCurrency {
  code: string;
  name: string;
  /** The CME future quoted in US dollars per unit of this currency. */
  future?: { root: string; size: number; cycle: 'quarterly' | 'monthly' };
  /** CFTC contract market code, for the weekly positioning report. USD: the ICE dollar index future. */
  cftc?: string;
}

export const FX_CURRENCIES: Record<string, FxCurrency> = {
  USD: { code: 'USD', name: 'US dollar', cftc: '098662' },
  EUR: { code: 'EUR', name: 'Euro', future: { root: '6E', size: 125_000, cycle: 'quarterly' }, cftc: '099741' },
  JPY: { code: 'JPY', name: 'Japanese yen', future: { root: '6J', size: 12_500_000, cycle: 'quarterly' }, cftc: '097741' },
  GBP: { code: 'GBP', name: 'British pound', future: { root: '6B', size: 62_500, cycle: 'quarterly' }, cftc: '096742' },
  CHF: { code: 'CHF', name: 'Swiss franc', future: { root: '6S', size: 125_000, cycle: 'quarterly' }, cftc: '092741' },
  CAD: { code: 'CAD', name: 'Canadian dollar', future: { root: '6C', size: 100_000, cycle: 'quarterly' }, cftc: '090741' },
  AUD: { code: 'AUD', name: 'Australian dollar', future: { root: '6A', size: 100_000, cycle: 'quarterly' }, cftc: '232741' },
  NZD: { code: 'NZD', name: 'New Zealand dollar', future: { root: '6N', size: 100_000, cycle: 'quarterly' }, cftc: '112741' },
  MXN: { code: 'MXN', name: 'Mexican peso', future: { root: '6M', size: 500_000, cycle: 'quarterly' }, cftc: '095741' },
  BRL: { code: 'BRL', name: 'Brazilian real', future: { root: '6L', size: 100_000, cycle: 'monthly' }, cftc: '102741' },
  ZAR: { code: 'ZAR', name: 'South African rand', future: { root: '6Z', size: 500_000, cycle: 'quarterly' }, cftc: '122741' },
};

export interface FxPair {
  symbol: string;
  name: string;
  base: string;
  quote: string;
  group: 'major' | 'cross' | 'emerging' | 'index';
  decimals: number;
  /** Yahoo Finance ticker for the spot rate. */
  ticker: string;
}

export const FX_BENCHMARK = 'DXY';

/** The dollar index's weights that have a CME future (SEK, 4% of it, has none). Its volume is theirs together. */
export const DXY_COMPONENTS = ['EUR', 'JPY', 'GBP', 'CAD', 'CHF'];

const LIST: Array<[symbol: string, group: FxPair['group'], decimals: number]> = [
  ['EURUSD', 'major', 5], ['GBPUSD', 'major', 5], ['USDJPY', 'major', 3], ['USDCHF', 'major', 5],
  ['AUDUSD', 'major', 5], ['USDCAD', 'major', 5], ['NZDUSD', 'major', 5],
  ['EURGBP', 'cross', 5], ['EURJPY', 'cross', 3], ['EURCHF', 'cross', 5], ['EURAUD', 'cross', 5], ['EURCAD', 'cross', 5], ['EURNZD', 'cross', 5],
  ['GBPJPY', 'cross', 3], ['GBPCHF', 'cross', 5], ['GBPAUD', 'cross', 5], ['GBPCAD', 'cross', 5], ['GBPNZD', 'cross', 5],
  ['AUDJPY', 'cross', 3], ['AUDNZD', 'cross', 5], ['AUDCAD', 'cross', 5], ['AUDCHF', 'cross', 5],
  ['NZDJPY', 'cross', 3], ['NZDCAD', 'cross', 5], ['NZDCHF', 'cross', 5],
  ['CADJPY', 'cross', 3], ['CADCHF', 'cross', 5], ['CHFJPY', 'cross', 3],
  ['USDMXN', 'emerging', 4], ['USDBRL', 'emerging', 4], ['USDZAR', 'emerging', 4],
];

export const FX_PAIRS: FxPair[] = [
  { symbol: FX_BENCHMARK, name: 'US dollar index', base: 'USD', quote: '', group: 'index', decimals: 3, ticker: 'DX-Y.NYB' },
  ...LIST.map(([symbol, group, decimals]) => {
    const base = symbol.slice(0, 3);
    const quote = symbol.slice(3);
    return { symbol, name: `${FX_CURRENCIES[base].name} / ${FX_CURRENCIES[quote].name}`, base, quote, group, decimals, ticker: `${symbol}=X` };
  }),
];

/** Sectors: pairs grouped by their base currency. */
export const FX_SECTORS: SectorDef[] = [
  { id: 'EUR', label: 'Euro (EUR)' },
  { id: 'GBP', label: 'Pound (GBP)' },
  { id: 'USD', label: 'Dollar (USD)' },
  { id: 'AUD', label: 'Aussie (AUD)' },
  { id: 'NZD', label: 'Kiwi (NZD)' },
  { id: 'CAD', label: 'Canadian (CAD)' },
  { id: 'CHF', label: 'Swiss (CHF)' },
];

/** How a pair moves with the dollar index: with it (USD is the base), against it (USD is the quote), or not at all (a cross). */
export const benchmarkBeta = (p: FxPair): 1 | -1 | 0 => (p.group === 'index' || p.base === 'USD' ? 1 : p.quote === 'USD' ? -1 : 0);

/** The currencies whose futures volume a pair reads its participation from. */
export const volumeLegs = (p: FxPair): string[] =>
  p.group === 'index' ? DXY_COMPONENTS : [p.base, p.quote].filter(c => FX_CURRENCIES[c]?.future);

/** The currencies whose hedge-fund positioning a pair reads, and which way each one lifts the pair. */
export function positioningLegs(p: FxPair): Array<{ currency: string; side: 1 | -1 }> {
  if (p.group === 'index') return [{ currency: 'USD', side: 1 }];
  // For a dollar pair, the other currency's future is the one that tells: the dollar index future is a small, separate market.
  return [{ currency: p.base, side: 1 as const }, { currency: p.quote, side: -1 as const }].filter(l => l.currency !== 'USD');
}

/* ---------------------------------------------------------------- futures contract months */

const MONTH_CODES = 'FGHJKMNQUVXZ';
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

/** CME currency futures stop trading two business days before the third Wednesday of the month (the Monday). */
function quarterlyLastDay(y: number, m: number): string {
  const firstWeekday = new Date(Date.UTC(y, m, 1)).getUTCDay();
  const thirdWednesday = 1 + ((3 - firstWeekday + 7) % 7) + 14;
  return iso(y, m, thirdWednesday - 2);
}

/** Brazilian real futures stop on the last business day of the month before the contract month. */
function monthlyLastDay(y: number, m: number): string {
  const d = new Date(Date.UTC(y, m, 0)); // last day of the month before
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * The two nearest contract months as Yahoo tickers (e.g. 6EZ26.CME, 6EH27.CME). Reading both keeps
 * the volume honest through the quarterly roll, when trading moves from one month to the next.
 */
export function futuresTickers(root: string, cycle: 'quarterly' | 'monthly', now: number): [string, string] {
  const today = new Date(now).toISOString().slice(0, 10);
  const out: string[] = [];
  const start = new Date(now);
  for (let i = 0; out.length < 2 && i < 30; i++) {
    const y = start.getUTCFullYear() + Math.floor((start.getUTCMonth() + i) / 12);
    const m = (start.getUTCMonth() + i) % 12;
    if (cycle === 'quarterly' && m % 3 !== 2) continue;
    const last = cycle === 'quarterly' ? quarterlyLastDay(y, m) : monthlyLastDay(y, m);
    if (last <= today) continue; // expired, or its last day (little volume left)
    out.push(`${root}${MONTH_CODES[m]}${String(y % 100).padStart(2, '0')}.CME`);
  }
  return [out[0], out[1]];
}
