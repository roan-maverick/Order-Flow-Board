/** One 5-minute bar. `tb` is the volume bought by aggressive buyers (taker buy), where the venue reports it. */
export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  tb?: number;
}

/** Open interest at a moment, in contracts / base units (what the % change is read from). */
export interface OIPoint {
  t: number;
  oi: number;
}

/** Open interest by strike: [strike, call OI, put OI]. */
export type StrikeRow = [number, number, number];

export interface OptionsBook {
  /** Contracts traded today, calls and puts. Null when the source has no volume. */
  callVol: number | null;
  putVol: number | null;
  strikes: StrikeRow[];
}

export interface AssetSeries {
  symbol: string;
  /** Exchange symbol, when it differs from the display symbol (e.g. 1000PEPEUSDT). */
  venueSymbol?: string;
  name: string;
  sector: string;
  candles: Candle[];
  /** Crypto: perpetual open interest through the session. */
  oi?: OIPoint[];
  /** Crypto: the latest open interest in USD. */
  oiUsd?: number | null;
  /** Crypto: the latest funding rate, as a fraction per interval. */
  funding?: number | null;
  /** US: the previous session's close. */
  prevClose?: number | null;
  /** US: the average volume of each 5-minute slot of the session over prior days, slot 0 = the open. */
  avgSlotVol?: number[];
  options?: OptionsBook | null;
  /**
   * Which list the name belongs to. US: the S&P 500, an index ETF, or a popular name outside the index.
   * Forex: a major (against the US dollar), a cross, an emerging-market pair, or the dollar index.
   * Commodities: a major contract (gold, oil, corn…), one of the others, or the dollar index.
   */
  group?: 'sp500' | 'etf' | 'popular' | 'major' | 'cross' | 'emerging' | 'index' | 'other';
  /** Forex and commodities: decimals the price is quoted to (EURUSD 5, USDJPY 3, gold 1). */
  decimals?: number;
  /**
   * Forex: how the pair moves with the benchmark (the dollar index). 1 when the dollar is the
   * base (USDJPY rises with the dollar), -1 when it is the quote (EURUSD falls), 0 for a cross.
   * Commodities: -1 (priced in dollars, they tend to rise as the dollar falls) or 0 (a mostly US market).
   */
  benchmarkBeta?: 1 | -1 | 0;
  /** Forex: the currencies whose CME futures volume stands in for the pair's (spot FX has no central volume). */
  volumeFrom?: string[];
  /** Forex: bars from this time on carry no volume yet (CME futures arrive about 10 minutes after spot). */
  volumeUntil?: number | null;
  /** Forex: hedge funds' weekly futures positioning in the pair's currencies (CFTC). */
  positioning?: FxPositioning | null;
  /** Commodities: the contract month the price is read from, as the exchange writes it (GCG27). */
  contract?: string;
  /** Commodities: the exchange (COMEX, NYMEX, CBOT, ICE US, CME). */
  venue?: string;
  /** Commodities: US dollars per contract for one unit of the quoted price (gold 100: 100 ounces). */
  multiplier?: number;
  /** Commodities: managed money's weekly futures positioning (CFTC). */
  managedMoney?: ManagedMoney | null;
}

/**
 * Commodities: how managed money (hedge funds, CTAs, commodity pools) changed its futures position
 * in the CFTC's latest weekly report, as a share of the market's open interest.
 */
export interface ManagedMoney {
  /** The Tuesday the report's positions are from (YYYY-MM-DD). */
  weekTo: string;
  /** Net position (long − short) change over the week, % of open interest. */
  netChangePct: number;
  /** Net position now, % of open interest. */
  netPct: number;
}

/**
 * Forex: how leveraged funds (hedge funds, CTAs) changed their futures position in each of a pair's
 * currencies in the CFTC's latest weekly report, as a share of that future's open interest.
 */
export interface FxPositioning {
  /** The Tuesday the report's positions are from (YYYY-MM-DD). */
  weekTo: string;
  /** side: 1 for the base currency (buying it lifts the pair), -1 for the quote. */
  legs: Array<{ currency: string; side: 1 | -1; netChangePct: number; netPct: number }>;
}

export type MarketId = 'crypto' | 'us' | 'forex' | 'commodities';

export interface MarketData {
  market: MarketId;
  /** Shown in the status line: "Binance perps", "Demo session", … */
  source: string;
  /** true while the data follows the clock; false for a replay or a saved session. */
  live: boolean;
  /** e.g. "15-min delayed" */
  note?: string;
  asOf: number;
  /**
   * US: the session open and close, epoch ms. Forex: the FX day, 17:00 to 17:00 New York.
   * Commodities: the CME day, 18:00 New York the evening before to 17:00.
   */
  session?: { open: number; close: number };
  /** US: the New York date of the session shown (YYYY-MM-DD). Forex and commodities: the date the day closes on. */
  sessionDate?: string;
  /**
   * US: true while the regular session is open. Forex: true from Sunday to Friday 17:00 New York.
   * Commodities: true while the CME day is open (Sunday 18:00 to Friday 17:00, with a break at 17:00 each day).
   */
  marketOpen?: boolean;
  benchmark: string;
  assets: AssetSeries[];
}
