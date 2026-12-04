import { describe, expect, it } from 'vitest';
import { buildFlow } from './flow';
import { assetJson, assetText, boardJson, boardText } from './report';
import { selectUniverse } from './universe';
import { demoCommodities } from '../data/demo';
import { COMMODITIES, COMMODITY_BY_SYMBOL, commoditySymbol, contractTickers, tradingSlots } from '../data/commodities';
import { cmeSessionOf, lastCmeDay } from '../data/time';
import type { AssetSeries, Candle, ManagedMoney, MarketData } from '../data/types';

const BAR = 300_000;
const iso = (t: number) => new Date(t).toISOString();

describe('the CME day', () => {
  it('runs 18:00 to 17:00 New York, named by the day it closes on', () => {
    expect(iso(cmeSessionOf('2026-12-04').open)).toBe('2026-12-03T23:00:00.000Z'); // Thursday 18:00 New York
    expect(iso(cmeSessionOf('2026-12-04').close)).toBe('2026-12-04T22:00:00.000Z'); // Friday 17:00
    expect(iso(cmeSessionOf('2026-07-14').open)).toBe('2026-07-13T22:00:00.000Z'); // summer time
  });

  it('shows the day that just closed through the daily break, and Friday over the weekend', () => {
    expect(lastCmeDay(Date.parse('2026-12-03T03:00:00Z')).date).toBe('2026-12-03'); // Wed 22:00: Thursday's day
    expect(lastCmeDay(Date.parse('2026-12-03T22:30:00Z')).date).toBe('2026-12-03'); // Thu 17:30: the break
    expect(lastCmeDay(Date.parse('2026-12-03T23:05:00Z')).date).toBe('2026-12-04'); // Thu 18:05: Friday's day has opened
    expect(lastCmeDay(Date.parse('2026-12-05T15:00:00Z')).date).toBe('2026-12-04'); // Saturday
    expect(lastCmeDay(Date.parse('2026-12-06T22:30:00Z')).date).toBe('2026-12-04'); // Sunday 17:30, not open yet
    expect(lastCmeDay(Date.parse('2026-12-06T23:30:00Z')).date).toBe('2026-12-07'); // Sunday 18:30: Monday's day
  });
});

describe('commodity contracts', () => {
  const on = (date: string) => Date.parse(`${date}T12:00:00Z`);
  const tickers = (symbol: string, date: string) => contractTickers(COMMODITY_BY_SYMBOL[symbol], on(date));

  it('reads the two nearest months of each one\'s own cycle', () => {
    expect(tickers('GOLD', '2026-12-04')).toEqual(['GCZ26.CMX', 'GCG27.CMX']);
    expect(tickers('WTI', '2026-12-04')).toEqual(['CLF27.NYM', 'CLG27.NYM']);
    expect(tickers('CORN', '2026-12-04')).toEqual(['ZCZ26.CBT', 'ZCH27.CBT']);
    expect(tickers('SOYBEAN', '2026-12-04')).toEqual(['ZSF27.CBT', 'ZSH27.CBT']);
    expect(tickers('SUGAR', '2026-12-04')).toEqual(['SBH27.NYB', 'SBK27.NYB']);
    expect(tickers('CATTLE', '2026-12-04')).toEqual(['LEZ26.CME', 'LEG27.CME']);
  });

  it('moves on near each contract\'s last trading day', () => {
    expect(tickers('WTI', '2026-12-19')).toEqual(['CLG27.NYM', 'CLH27.NYM']); // crude stops a few days before the 25th of the month before
    expect(tickers('BRENT', '2026-12-04')).toEqual(['BZG27.NYM', 'BZH27.NYM']); // Brent: two months before
    expect(tickers('CORN', '2026-12-13')).toEqual(['ZCH27.CBT', 'ZCK27.CBT']); // grains: the business day before the 15th
    expect(tickers('COTTON', '2026-12-06')).toEqual(['CTH27.NYB', 'CTK27.NYB']);
    expect(tickers('GOLD', '2026-12-26')).toEqual(['GCG27.CMX', 'GCJ27.CMX']);
  });

  it('knows each market\'s hours', () => {
    const slots = (s: string) => tradingSlots(COMMODITY_BY_SYMBOL[s]).filter(Boolean).length;
    expect(slots('GOLD')).toBe(276); // 23 hours
    expect(slots('CORN')).toBe(211); // the overnight and day sessions
    expect(slots('CATTLE')).toBe(55); // 09:30 to 14:05 New York
    expect(tradingSlots(COMMODITY_BY_SYMBOL.COTTON)[36]).toBe(true); // 21:00 New York
    expect(tradingSlots(COMMODITY_BY_SYMBOL.COFFEE)[36]).toBe(false);
  });

  it('understands the names people use', () => {
    for (const s of ['GOLD', 'gold', 'GC', 'GC=F', 'GCG27.CMX', 'XAU', 'XAU/USD']) expect(commoditySymbol(s)).toBe('GOLD');
    expect(commoditySymbol('crude oil')).toBe('WTI');
    expect(commoditySymbol('CL=F')).toBe('WTI');
    expect(commoditySymbol('soybeans')).toBe('SOYBEAN');
    expect(commoditySymbol('dx-y.nyb')).toBe('DXY');
    expect(commoditySymbol('NVDA')).toBeNull();
  });
});

/** A commodities board over one CME day, every name moving in a straight line from its settlement. */
const DATE = '2026-11-25';
const SESSION = cmeSessionOf(DATE);
const N = 120; // ten hours of bars

function series(symbol: string, from: number, to: number, o: Partial<AssetSeries> & { vol?: number; usual?: number } = {}): AssetSeries {
  const { vol = 100, usual = 100, ...rest } = o;
  const c = COMMODITY_BY_SYMBOL[symbol];
  const candles: Candle[] = Array.from({ length: N }, (_, i) => {
    const p = from + ((to - from) * (i + 1)) / N;
    return { t: SESSION.open + i * BAR, o: p, h: p, l: p, c: p, v: vol };
  });
  return {
    symbol, name: c?.name ?? symbol, sector: c?.sector ?? 'dollar', group: c ? c.group : 'index', candles, prevClose: from, decimals: c?.decimals ?? 3,
    ...(c ? { avgSlotVol: new Array(288).fill(usual), benchmarkBeta: c.dollarBeta, contract: `${c.root}F27`, venue: c.venue, multiplier: c.multiplier } : { candles: candles.map(k => ({ ...k, v: 0 })) }),
    ...rest,
  };
}

const file = (assets: AssetSeries[]): MarketData => ({ market: 'commodities', source: 'test', live: true, marketOpen: true, asOf: SESSION.open + N * BAR, session: SESSION, sessionDate: DATE, benchmark: 'DXY', assets });
const mm = (netChangePct: number, netPct = 20): ManagedMoney => ({ weekTo: '2026-11-17', netChangePct, netPct });

describe('commodity readings', () => {
  const flow = buildFlow(file([
    series('DXY', 100, 99.5), // the dollar fell
    series('GOLD', 4000, 4060, { vol: 200, managedMoney: mm(1.5) }), // up on heavy volume, funds bought
    series('SILVER', 50, 51, { managedMoney: mm(-0.8) }),
    series('COPPER', 5, 5.05),
    series('WTI', 80, 79, { vol: 50 }), // down on light volume, against a falling dollar
    series('BRENT', 85, 84),
    series('CATTLE', 220, 223),
  ]), 'day');
  const by = Object.fromEntries(flow.assets.map(a => [a.symbol, a]));
  const check = (symbol: string, id: string) => by[symbol].checks.find(c => c.id === id)!;

  it('measures the day from the settlement and reads build-up from the contract\'s own volume', () => {
    expect(by.GOLD.base).toBe(4000);
    expect(by.GOLD.changePct).toBeCloseTo(1.5);
    expect(by.GOLD.rvol).toBeCloseTo(2);
    expect(by.GOLD.buildUp.code).toBe('ACCUMULATION');
    expect(by.WTI.buildUp.code).toBe('DRIFT_DOWN');
    expect(check('GOLD', 'fresh')).toMatchObject({ label: 'Heavy futures volume behind the move', pass: true });
    expect(check('GOLD', 'fresh').note).toBe('GCF27 volume at 2.00× its usual pace for this time of day');
    expect(by.GOLD.futures).toMatchObject({ contract: 'GCF27', venue: 'COMEX', volumeUsd: expect.any(Number) });
    expect(by.GOLD.futures!.volumeUsd).toBeCloseTo(by.GOLD.candles.reduce((s, c) => s + c.v * c.c * 100, 0));
    expect(by.GOLD.fx).toBeNull();
    expect(flow.end).toBe(SESSION.close); // the day window spans the whole CME day
  });

  it('asks whether managed money positioned the same way, and says why Brent has no reading', () => {
    expect(check('GOLD', 'flow')).toMatchObject({ label: 'Managed money positioned the same way', pass: true });
    expect(check('GOLD', 'flow').note).toContain('net position +1.5% of open interest (now net long 20%)');
    expect(check('SILVER', 'flow').pass).toBe(false);
    expect(check('BRENT', 'flow').pass).toBeNull();
    expect(check('BRENT', 'flow').note).toContain('ICE Futures Europe');
    expect(check('COPPER', 'flow').note).toBe('no CFTC positioning report for this market');
  });

  it('expects the dollar to move the other way, except for livestock', () => {
    expect(check('GOLD', 'market')).toMatchObject({ label: 'The dollar (DXY) agrees', pass: true });
    expect(check('GOLD', 'market').note).toContain('commodities tend to rise as the dollar falls');
    expect(check('WTI', 'market').pass).toBe(false); // fell while the dollar fell
    expect(check('CATTLE', 'market').pass).toBeNull();
    expect(check('CATTLE', 'market').note).toBe('a mostly US market: the dollar says little');
  });

  it('asks the sector once it has three names on the board', () => {
    expect(check('GOLD', 'sector')).toMatchObject({ label: 'The sector agrees', pass: true, note: 'Metals median +1.50%' });
    expect(check('WTI', 'sector').pass).toBeNull();
    expect(check('WTI', 'sector').note).toBe('too few energy on the board to say');
    expect(check('DXY', 'sector').note).toBe('the benchmark, not a commodity');
    expect(by.DXY.rvol).toBeNull();
    expect(check('DXY', 'fresh').note).toBe('the dollar index has no volume of its own');
  });

  it('compares a window that crosses the daily break with its own time of day', () => {
    // Bars from 14:00 to 17:00 New York the day before, then the first hour after the 18:00 open.
    // The afternoon usually trades twice as much as the evening.
    const usual = Array.from({ length: 288 }, (_, s) => (s >= 240 ? 100 : 50));
    const candles: Candle[] = Array.from({ length: 48 }, (_, i) => ({ t: i < 36 ? SESSION.open - (48 - i) * BAR : SESSION.open + (i - 36) * BAR, o: 1, h: 1, l: 1, c: 1 + i * 1e-3, v: 100 }));
    const asOf = SESSION.open + 12 * BAR; // 19:00
    const rvol = buildFlow({ ...file([{ ...series('GOLD', 1, 1.05), candles, avgSlotVol: usual }]), asOf }, '4h').assets[0].rvol;
    // The 4h window starts at 15:00: 24 afternoon bars (usual 100) and 12 evening bars (usual 50), 100 traded in each.
    expect(rvol).toBeCloseTo(3600 / (24 * 100 + 12 * 50));
  });

  it('writes the contract, futures value and managed money into the JSON and the text', () => {
    const json = assetJson(by.GOLD) as Record<string, unknown>;
    expect(json.contract).toBe('GCF27 (COMEX)');
    expect(json.futuresVolumeUsd).toBeGreaterThan(0);
    expect(json.managedMoney).toEqual({ weekTo: '2026-11-17', netChangePctOfOpenInterest: 1.5, netPctOfOpenInterest: 20 });
    expect(json).not.toHaveProperty('hedgeFunds');
    const text = assetText(by.GOLD, flow);
    expect(text).toContain('Read from COMEX GCF27 futures: relative volume 2.00x');
    expect(text).toContain('Managed money (CFTC, week to 17 Nov): net position +1.5% of open interest');
  });
});

describe('demo commodities market', () => {
  const ASIA = Date.parse('2026-12-04T03:00:00Z'); // 22:00 New York: metals, energy, grains and cotton trade
  const NY = Date.parse('2026-12-04T15:00:00Z'); // 10:00 New York: everything trades

  it('shows only the markets that have opened in the CME day', () => {
    const asia = demoCommodities(ASIA);
    expect(asia.marketOpen).toBe(true);
    expect(asia.sessionDate).toBe('2026-12-04');
    const symbols = asia.assets.map(a => a.symbol);
    expect(symbols).toContain('GOLD');
    expect(symbols).toContain('CORN');
    expect(symbols).toContain('COTTON');
    expect(symbols).not.toContain('CATTLE');
    expect(symbols).not.toContain('COFFEE');
    expect(demoCommodities(NY).assets.length).toBe(COMMODITIES.length + 1);
  });

  it('builds a full board with the dollar index as the benchmark', () => {
    const data = demoCommodities(NY);
    const flow = buildFlow(data, 'day');
    expect(flow.benchmark?.symbol).toBe('DXY');
    expect(flow.sectors.map(s => s.id).sort()).toEqual(['energy', 'grains', 'livestock', 'metals', 'softs']); // the dollar index is the benchmark, not a sector
    expect(flow.benchmark?.sectorLabel).toBe('US dollar');
    const gold = flow.assets.find(a => a.symbol === 'GOLD')!;
    expect(gold.rvol).not.toBeNull();
    expect(gold.futures?.contract).toBe('GCG27');
    expect(gold.futures?.managedMoney).not.toBeNull();
    expect(flow.assets.find(a => a.symbol === 'BRENT')!.futures?.managedMoney).toBeNull();
    expect(flow.assets.filter(a => a.support || a.resistance).length).toBeGreaterThan(10);
    for (const w of ['4h', '1h'] as const) expect(buildFlow(data, w).assets.length).toBeGreaterThan(15);
  });

  it('is deterministic, and grows without rewriting the past', () => {
    const a = demoCommodities(NY);
    const later = demoCommodities(NY + 30 * 60_000);
    const gold = (d: MarketData) => d.assets.find(x => x.symbol === 'GOLD')!.candles;
    expect(buildFlow(a, '4h').assets.map(x => x.changePct)).toEqual(buildFlow(demoCommodities(NY), '4h').assets.map(x => x.changePct));
    expect(gold(later).slice(0, gold(a).length)).toEqual(gold(a));
  });

  it('shows Friday over the weekend, with the market closed', () => {
    const data = demoCommodities(Date.parse('2026-12-05T15:00:00Z'));
    expect(data.marketOpen).toBe(false);
    expect(data.sessionDate).toBe('2026-12-04');
    expect(data.asOf).toBe(cmeSessionOf('2026-12-04').close);
  });

  it('offers the majors and everything', () => {
    const data = demoCommodities(NY);
    expect(selectUniverse(data, 'majors')).toEqual(new Set(['DXY', 'GOLD', 'SILVER', 'COPPER', 'WTI', 'BRENT', 'NATGAS', 'CORN', 'WHEAT', 'SOYBEAN']));
    expect(selectUniverse(data, 'all').size).toBe(COMMODITIES.length + 1);
  });

  it('writes a commodities brief, with seven-letter names lined up', () => {
    const flow = buildFlow(demoCommodities(NY), 'day');
    const text = boardText(flow, { universe: 'All' }, 40);
    expect(text).toContain('GLOBAL ORDER FLOW: COMMODITIES (All, Day window, since the previous settlement)');
    expect(text).toContain('SECTORS (median move):');
    expect(text).toContain('managed money positioned the same way');
    expect(text).toContain('not investment advice');
    const rows = text.split('\n').filter(l => /^ {2}[A-Z]+ +[+-]\d/.test(l));
    expect(rows.length).toBeGreaterThan(10);
    expect(new Set(rows.map(l => l.indexOf('%')))).toEqual(new Set([17])); // the moves line up
    const json = boardJson(flow, { universe: 'All' }) as { market: string; bullish: Array<Record<string, unknown>> };
    expect(json.market).toBe('commodities');
    expect(json.bullish[0]).toHaveProperty('contract');
    expect(json.bullish[0]).toHaveProperty('managedMoney');
  });
});
