import type { AssetSeries, Candle, FxPositioning, MarketData, OIPoint, StrikeRow } from './types';
import { CRYPTO_ASSETS } from './universe';
import { US_ETFS, US_POPULAR } from './sectors';
import { benchmarkBeta, FX_BENCHMARK, FX_PAIRS, positioningLegs, volumeLegs } from './forex';
import sp500 from './sp500.json';
import { BAR, floorTo, FX_SLOTS, lastFxDay, lastUsSession, MIN, nyTime, nyDate } from './time';

/**
 * A simulated market for when no live source answers (offline, a blocked
 * region, or the US file has not been built yet). Deterministic: the same
 * moment gives the same board on every machine. It has a market mood, a
 * mood per sector and each asset's own move, and participation that agrees
 * with the move most of the time. Prices are illustrative, not quotes.
 */

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** A standard normal from a uniform source. */
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());

const CRYPTO_PRICES: Record<string, number> = {
  BTC: 104000, ETH: 3600, SOL: 178, XRP: 2.4, BNB: 980, DOGE: 0.19, ADA: 0.62, TRX: 0.29, AVAX: 21, SUI: 2.6, TON: 2.4,
  DOT: 3.4, NEAR: 2.5, APT: 4.1, LINK: 16.5, LTC: 98, BCH: 520, HYPE: 41, ENA: 0.42, AAVE: 230, UNI: 7.8, ARB: 0.36,
  OP: 0.52, PEPE: 0.0000078, SHIB: 0.0000112, BONK: 0.0000145, WIF: 0.58, TRUMP: 7.9, FARTCOIN: 0.38, PENGU: 0.019,
  WLD: 0.82, FET: 0.36, RENDER: 2.6, TAO: 410, VIRTUAL: 1.1, ONDO: 0.68, TIA: 1.15, SEI: 0.21, INJ: 9.2, LDO: 0.92,
  CRV: 0.56, PENDLE: 3.1, JUP: 0.39, XLM: 0.29, HBAR: 0.18, ETC: 15.8, ICP: 4.3, ALGO: 0.18, ATOM: 3.4, FIL: 1.9,
  ZEC: 520, XMR: 360, POL: 0.19, STX: 0.48, ASTER: 1.05, WLFI: 0.14, PUMP: 0.0042, XPL: 0.31, ORDI: 5.2, FLOKI: 0.000068,
};

const SECTOR_BETA: Record<string, number> = { majors: 0.8, l1: 1.2, l2: 1.3, defi: 1.25, meme: 1.8, ai: 1.5, rwa: 1.1, exchange: 0.9, payments: 1.0, other: 1.2 };

/** A day's mood from the date alone, so a day keeps its character. */
function dayMood(seedKey: string) {
  const r = rng(hash(seedKey));
  return { market: gauss(r) * 0.9, sectors: new Map<string, number>(), r };
}

interface WalkOpts {
  start: number;
  bars: number;
  price: number;
  vol: number; // per-bar sd, fraction
  drift: (bar: number) => number; // per-bar drift, fraction
  r: () => number;
  baseVolume: number;
  volumeShape?: (bar: number) => number;
}

function walk({ start, bars, price, vol, drift, r, baseVolume, volumeShape }: WalkOpts): Candle[] {
  const out: Candle[] = [];
  let p = price;
  for (let i = 0; i < bars; i++) {
    const ret = drift(i) + gauss(r) * vol;
    const o = p;
    const c = Math.max(o * (1 + ret), o * 0.5);
    const wick = Math.abs(gauss(r)) * vol * 0.6;
    const h = Math.max(o, c) * (1 + wick);
    const l = Math.min(o, c) * (1 - Math.abs(gauss(r)) * vol * 0.6);
    const shape = volumeShape ? volumeShape(i) : 1;
    const v = baseVolume * shape * (0.6 + r() * 0.8) * (1 + Math.abs(ret) / vol * 0.25);
    const buyShare = Math.min(0.85, Math.max(0.15, 0.5 + (ret / vol) * 0.07 + gauss(r) * 0.03));
    out.push({ t: start + i * BAR, o, h, l, c, v, tb: v * buyShare });
    p = c;
  }
  return out;
}

export function demoCrypto(now = Date.now(), count = 60): MarketData {
  const asOf = floorTo(now, MIN);
  const end = floorTo(asOf, BAR);
  const bars = 48 * 12 + 1;
  const start = end - (bars - 1) * BAR;
  const daySeed = new Date(start).toISOString().slice(0, 10);
  const mood = dayMood(`crypto:${daySeed}`);
  const sectorMood = (id: string) => {
    if (!mood.sectors.has(id)) mood.sectors.set(id, gauss(rng(hash(`${daySeed}:${id}`))) * 0.9);
    return mood.sectors.get(id)!;
  };
  // A market-wide path every name shares, so the board moves as one market.
  const mr = rng(hash(`common:${daySeed}`));
  const common = Array.from({ length: bars }, () => gauss(mr) * 0.0006 + mood.market * 0.0001);

  const symbols = Object.keys(CRYPTO_PRICES).slice(0, count);
  const assets: AssetSeries[] = symbols.map(sym => {
    const [name, sector] = CRYPTO_ASSETS[sym] ?? [sym, 'other'];
    const r = rng(hash(`${sym}:${daySeed}`));
    const beta = SECTOR_BETA[sector] ?? 1.2;
    const own = gauss(r) * 1.2 + sectorMood(sector) * 0.8;
    const turn = Math.floor(r() * bars);
    const turnSize = gauss(r) * 0.8;
    const vol = 0.0011 * beta * (sym === 'BTC' ? 0.7 : 1);
    const candles = walk({
      start, bars, price: CRYPTO_PRICES[sym], vol, r,
      baseVolume: 1e6 / CRYPTO_PRICES[sym] * (sym === 'BTC' ? 40 : sym === 'ETH' ? 25 : 3 + r() * 4),
      drift: i => common[i] * beta + (own + (i > turn ? turnSize : 0)) * vol * 0.04,
    });
    // Open interest: rises with fresh positioning, more often than not with the move.
    const oi: OIPoint[] = [];
    let units = (CRYPTO_PRICES[sym] > 0 ? 3e8 / CRYPTO_PRICES[sym] : 1e6) * (sym === 'BTC' ? 60 : sym === 'ETH' ? 30 : 0.4 + r() * 2);
    const fresh = r() < 0.65 ? 1 : -1;
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      const move = (c.c - c.o) / c.o / vol;
      units *= 1 + (Math.abs(move) * 0.0009 * fresh + gauss(r) * 0.0007);
      oi.push({ t: c.t + BAR, oi: units });
    }
    const last = candles[candles.length - 1].c;
    return {
      symbol: sym, name, sector, candles, oi, oiUsd: units * last,
      funding: Math.round((0.0001 + own * 0.00004 + gauss(r) * 0.00003) * 1e6) / 1e6,
      options: sym === 'BTC' || sym === 'ETH' ? demoStrikes(last, r, sym === 'BTC' ? 2000 : 100) : null,
    };
  });
  return { market: 'crypto', source: 'Demo market', live: true, note: 'simulated prices', asOf, benchmark: 'BTC', assets };
}

function demoStrikes(spot: number, r: () => number, step: number): { callVol: number; putVol: number; strikes: StrikeRow[] } {
  const strikes: StrikeRow[] = [];
  const atm = Math.round(spot / step) * step;
  for (let k = -12; k <= 12; k++) {
    const strike = atm + k * step;
    const round = strike % (step * 5) === 0 ? 2.4 : 1;
    const call = k >= 0 ? Math.exp(-Math.abs(k - 3) / 4) * round * (2000 + r() * 2000) : r() * 300;
    const put = k <= 0 ? Math.exp(-Math.abs(k + 3) / 4) * round * (2000 + r() * 2000) : r() * 300;
    strikes.push([strike, Math.round(call), Math.round(put)]);
  }
  return { callVol: Math.round(1e4 + r() * 2e4), putVol: Math.round(1e4 + r() * 2e4), strikes };
}

const US_PRICES: Record<string, number> = {
  SPY: 672, QQQ: 610, IWM: 245, NVDA: 188, TSLA: 445, AAPL: 268, MU: 225, AMD: 245, INTC: 38, META: 625, AMZN: 245,
  MSTR: 265, GOOGL: 280, PLTR: 182, ORCL: 245, CRWV: 105, HOOD: 135, AVGO: 345, MSFT: 505, SOFI: 28, IREN: 62, MARA: 18,
  WULF: 14, COIN: 315, IBIT: 58, SMH: 360, TSM: 300, ARM: 165, QCOM: 172, SMCI: 46, ASML: 1040, NFLX: 1110, UBER: 96,
  CRM: 245, ADBE: 335, NOW: 880, SNOW: 255, SHOP: 160, APP: 640, RDDT: 205, JPM: 305, BAC: 52, GS: 790, WFC: 86, V: 340,
  MA: 560, PYPL: 66, XOM: 116, CVX: 156, OXY: 42, LLY: 860, UNH: 335, JNJ: 188, PFE: 25, HIMS: 48, COST: 920, WMT: 102,
  HD: 380, NKE: 64, MCD: 300, RIVN: 13, F: 13, BA: 205, CAT: 560, GE: 300, LMT: 470, DIS: 112, T: 26, TLT: 90, GLD: 365,
};

const US_BETA: Record<string, number> = {
  tech: 1.35, comm: 1.15, discretionary: 1.2, staples: 0.6, financials: 1.0, health: 0.75, industrials: 0.95,
  energy: 1.05, materials: 0.95, utilities: 0.55, realestate: 0.85, etf: 1, popular: 2.1,
};

/** Every name on the demo US board: the index ETFs, the S&P 500 and the popular extras. */
export function demoUsNames(): Array<{ symbol: string; name: string; sector: string; group: 'sp500' | 'etf' | 'popular' }> {
  const all = [
    ...US_ETFS.map(([symbol, name]) => ({ symbol, name, sector: 'etf', group: 'etf' as const })),
    ...(sp500.members as Array<[string, string, string]>).map(([symbol, name, sector]) => ({ symbol, name, sector, group: 'sp500' as const })),
    ...US_POPULAR.map(([symbol, name]) => ({ symbol, name, sector: 'popular', group: 'popular' as const })),
  ];
  const seen = new Set<string>();
  return all.filter(n => !seen.has(n.symbol) && !!seen.add(n.symbol)); // a popular name may since have joined the index
}

/** U-shaped intraday volume: heavy at the open and the close. */
const uShape = (slot: number, slots = 78) => {
  const x = slot / (slots - 1);
  return 0.55 + 1.6 * (x - 0.5) ** 2 * 4 * 0.5 + (slot < 3 ? 1.2 : 0) + (slot > slots - 4 ? 0.9 : 0);
};

export function demoUs(now = Date.now()): MarketData {
  const session = lastUsSession(now);
  const asOf = Math.min(floorTo(now, MIN), session.close);
  const slots = 78;
  const done = Math.max(1, Math.min(slots, Math.floor((asOf - session.open) / BAR)));
  const mood = dayMood(`us:${session.date}`);
  const sectorMood = (id: string) => {
    if (!mood.sectors.has(id)) mood.sectors.set(id, gauss(rng(hash(`${session.date}:${id}`))) * 0.8);
    return mood.sectors.get(id)!;
  };
  const mr = rng(hash(`uscommon:${session.date}`));
  const common = Array.from({ length: slots }, () => gauss(mr) * 0.0011 + mood.market * 0.00018);
  const prevDates: number[] = [];
  for (let back = 1, t = session.open; prevDates.length < 4 && back < 12; back++) {
    const { date, weekday } = nyDate(t - back * 1440 * MIN);
    if (weekday === 0 || weekday === 6) continue;
    prevDates.push(nyTime(date, 9, 30));
  }

  const assets: AssetSeries[] = demoUsNames().map(({ symbol, name, sector, group }) => {
    const r = rng(hash(`${symbol}:${session.date}`));
    const ref = US_PRICES[symbol] ?? Math.round(15 + rng(hash(symbol))() ** 2 * 600);
    const beta = symbol === 'SPY' || symbol === 'QQQ' || symbol === 'DIA' ? 1 : symbol === 'IWM' ? 1.2 : (US_BETA[sector] ?? 1);
    const vol = sector === 'etf' ? 0.0006 : 0.0011 * beta * (0.8 + r() * 0.5);
    const big = US_PRICES[symbol] ? 4 : 1;
    const baseVolume = (symbol === 'SPY' ? 8e5 : symbol === 'QQQ' ? 5e5 : (big * 6e6) / ref) * (0.5 + r());
    const own = sector === 'etf' ? 0 : gauss(r) * 1.1 + sectorMood(sector) * 0.9;
    const gap = (mood.market * 0.4 + own * 0.5) * vol * 3;
    // Prior sessions, for relative volume.
    const prior: Candle[] = [];
    let p = ref * (1 - gap * 2);
    for (const open of [...prevDates].reverse()) {
      const day = walk({ start: open, bars: slots, price: p, vol, r, baseVolume, volumeShape: uShape, drift: () => gauss(r) * vol * 0.05 });
      prior.push(...day);
      p = day[day.length - 1].c;
    }
    const prevClose = p;
    const heavy = r() < 0.55 ? 1.5 : 0.75;
    const today = walk({
      start: session.open, bars: done, price: prevClose * (1 + gap), vol, r,
      baseVolume: baseVolume * heavy, volumeShape: uShape,
      drift: i => (sector === 'etf' ? common[i] * beta * 0.9 : common[i] * beta) + own * vol * 0.1,
    });
    const avgSlotVol = Array.from({ length: slots }, (_, slot) => {
      let s = 0;
      let n = 0;
      for (let d = 0; d < prevDates.length; d++) { const c = prior[d * slots + slot]; if (c) { s += c.v; n++; } }
      return n ? s / n : 0;
    });
    const spot = today[today.length - 1].c;
    const step = spot > 500 ? 10 : spot > 200 ? 5 : spot > 50 ? 2.5 : spot > 20 ? 1 : 0.5;
    const opts = demoStrikes(spot, r, step);
    const lean = own * 0.25;
    opts.callVol = Math.round(opts.callVol * Math.exp(lean));
    opts.putVol = Math.round(opts.putVol * Math.exp(-lean));
    const prevSession = prior.slice(-slots);
    return { symbol, name, sector, group, candles: [...prevSession, ...today].map(({ tb: _tb, ...c }) => c), prevClose, avgSlotVol, options: opts };
  });
  const marketOpen = now >= session.open && now < session.close;
  return {
    market: 'us', source: 'Demo session', live: marketOpen, marketOpen, note: 'simulated prices', asOf,
    session: { open: session.open, close: session.close }, sessionDate: session.date, benchmark: 'SPY', assets,
  };
}

/* ---------------------------------------------------------------- forex */

/** US dollars per unit of each currency, roughly. */
const FX_REF: Record<string, number> = { USD: 1, EUR: 1.085, GBP: 1.29, JPY: 1 / 155, CHF: 1 / 0.88, CAD: 1 / 1.4, AUD: 0.655, NZD: 0.585, MXN: 1 / 19.7, BRL: 1 / 5.65, ZAR: 1 / 17.4 };
/** Each currency's 5-minute move against the dollar (standard deviation, fraction). */
const FX_BAR_VOL: Record<string, number> = { EUR: 0.00024, GBP: 0.00028, JPY: 0.0003, CHF: 0.00026, CAD: 0.0002, AUD: 0.00032, NZD: 0.00034, MXN: 0.00045, BRL: 0.0006, ZAR: 0.0006 };
/** How each currency leans with the market's risk mood: commodity and emerging currencies with it, the yen and franc against. */
const FX_RISK: Record<string, number> = { EUR: 0.1, GBP: 0.3, JPY: -0.8, CHF: -0.6, CAD: 0.4, AUD: 1, NZD: 0.9, MXN: 1.2, BRL: 1.4, ZAR: 1.3 };
/** CME futures traded in a day, in US dollars. */
const FX_DAILY_USD: Record<string, number> = { EUR: 25e9, JPY: 20e9, GBP: 10e9, AUD: 8e9, CAD: 7e9, CHF: 3e9, NZD: 2e9, MXN: 3e9, BRL: 1e9, ZAR: 0.5e9 };

/** Futures activity through the FX day: the CME's daily break, a quiet Asia, a busy London and a busier London–New York overlap. */
function fxShape(slot: number): number {
  const h = slot / 12; // hours since 17:00 New York
  if (h < 1) return 0;
  if (h < 9) return 0.45;
  if (h < 15) return 1.25;
  if (h < 19) return 2.1;
  return 0.8;
}

/** The Tuesday of the latest CFTC report out by `date` (positions as of Tuesday, published on Friday). */
function lastCftcTuesday(date: string): string {
  const day = 86_400_000;
  const end = Date.parse(`${date}T12:00:00Z`);
  for (let t = end - 3 * day; ; t -= day) if (new Date(t).getUTCDay() === 2) return new Date(t).toISOString().slice(0, 10);
}

export function demoForex(now = Date.now()): MarketData {
  const session = lastFxDay(now);
  const asOf = Math.min(floorTo(now, MIN), session.close);
  const done = Math.max(1, Math.min(FX_SLOTS, Math.floor((asOf - session.open) / BAR)));
  // The day shown and the four FX days before it, oldest first.
  const days: Array<{ date: string; open: number }> = [session];
  while (days.length < 5) days.unshift(lastFxDay(days[0].open - MIN));

  // Each currency's value in dollars, bar by bar: its own noise, a shared risk mood, and the day's mood.
  const ccys = Object.keys(FX_BAR_VOL);
  const value: Record<string, number[]> = {};
  const usdVolume: Record<string, number[]> = {};
  const level: Record<string, number> = {};
  for (const c of ccys) {
    value[c] = [];
    usdVolume[c] = [];
    level[c] = FX_REF[c] * (1 + gauss(rng(hash(`fxlevel:${c}:${days[0].date}`))) * 0.01);
  }
  const times: number[] = [];
  days.forEach((day, di) => {
    const bars = di === days.length - 1 ? done : FX_SLOTS;
    const mood = Object.fromEntries(ccys.map(c => [c, gauss(rng(hash(`fxmood:${day.date}:${c}`)))]));
    const heavy = Object.fromEntries(ccys.map(c => [c, rng(hash(`fxheavy:${day.date}:${c}`))() < 0.5 ? 1.35 : 0.8]));
    const r = rng(hash(`fxday:${day.date}`));
    for (let s = 0; s < bars; s++) {
      times.push(day.open + s * BAR);
      const risk = gauss(r) * 0.00012;
      for (const c of ccys) {
        const ret = gauss(r) * FX_BAR_VOL[c] + risk * FX_RISK[c] + mood[c] * FX_BAR_VOL[c] * 0.05;
        level[c] *= 1 + ret;
        value[c].push(level[c]);
        const shape = fxShape(s);
        usdVolume[c].push(shape ? (FX_DAILY_USD[c] / FX_SLOTS) * shape * heavy[c] * (0.6 + r() * 0.8) * (1 + (Math.abs(ret) / FX_BAR_VOL[c]) * 0.3) : 0);
      }
    }
  });

  const n = times.length;
  const todayStart = n - done;
  const prevStart = todayStart - FX_SLOTS;
  const usd = (c: string, i: number) => (c === 'USD' ? 1 : value[c][i]);
  // The ICE dollar index formula; the Swedish krona follows the euro here.
  const dxy = (i: number) => 50.14348112 * usd('EUR', i) ** -0.576 * (1 / usd('JPY', i)) ** 0.136 * usd('GBP', i) ** -0.119
    * (1 / usd('CAD', i)) ** 0.091 * ((10 * FX_REF.EUR) / usd('EUR', i)) ** 0.042 * (1 / usd('CHF', i)) ** 0.036;

  const weekTo = lastCftcTuesday(session.date);
  const pr = rng(hash(`fxcftc:${weekTo}`));
  const funds = Object.fromEntries(['USD', ...ccys].map(c => [c, { netChangePct: Math.round((gauss(pr) * 1.6) * 100) / 100, netPct: Math.round(gauss(pr) * 12 * 100) / 100 }]));

  const assets: AssetSeries[] = FX_PAIRS.map(pair => {
    const px = (i: number) => (pair.group === 'index' ? dxy(i) : usd(pair.base, i) / usd(pair.quote, i));
    const legs = volumeLegs(pair);
    const vol = (i: number) => legs.reduce((s, c) => s + usdVolume[c][i], 0);
    const tidy = (x: number) => +x.toFixed(pair.decimals + 1);
    const wick = rng(hash(`fxwick:${pair.symbol}:${session.date}`));
    const candles: Candle[] = [];
    for (let i = prevStart; i < n; i++) {
      const o = px(Math.max(0, i - 1));
      const c = px(i);
      const span = Math.abs(c - o) + c * 0.00008 * (0.3 + wick());
      candles.push({ t: times[i], o: tidy(o), h: tidy(Math.max(o, c) + span * wick() * 0.6), l: tidy(Math.min(o, c) - span * wick() * 0.6), c: tidy(c), v: Math.round(vol(i)) });
    }
    const avgSlotVol = Array.from({ length: FX_SLOTS }, (_, s) => Math.round((vol(s) + vol(FX_SLOTS + s) + vol(2 * FX_SLOTS + s) + vol(3 * FX_SLOTS + s)) / 4));
    const positioning: FxPositioning = { weekTo, legs: positioningLegs(pair).map(l => ({ ...l, ...funds[l.currency] })) };
    return {
      symbol: pair.symbol, name: pair.name, sector: pair.base, group: pair.group, candles, prevClose: tidy(px(todayStart - 1)), avgSlotVol,
      decimals: pair.decimals, benchmarkBeta: benchmarkBeta(pair), volumeFrom: legs, volumeUntil: null, positioning,
    };
  });
  const marketOpen = now >= session.open && now < session.close;
  return {
    market: 'forex', source: 'Demo market', live: marketOpen, marketOpen, note: 'simulated prices', asOf,
    session: { open: session.open, close: session.close }, sessionDate: session.date, benchmark: FX_BENCHMARK, assets,
  };
}
