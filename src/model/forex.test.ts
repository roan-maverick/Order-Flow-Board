import { describe, expect, it } from 'vitest';
import { buildFlow } from './flow';
import { boardJson, boardText } from './report';
import { selectUniverse } from './universe';
import { demoForex } from '../data/demo';
import { FX_PAIRS, futuresTickers, positioningLegs, volumeLegs } from '../data/forex';
import { fxDateOf, fxSessionOf, lastFxDay } from '../data/time';
import type { AssetSeries, Candle, FxPositioning, MarketData } from '../data/types';

const BAR = 300_000;
const iso = (t: number) => new Date(t).toISOString();

describe('the FX day', () => {
  it('runs 17:00 to 17:00 New York and is named by the day it closes on', () => {
    expect(fxDateOf(Date.parse('2026-11-25T21:30:00Z'))).toBe('2026-11-25'); // Wed 16:30 New York
    expect(fxDateOf(Date.parse('2026-11-25T23:30:00Z'))).toBe('2026-11-26'); // Wed 18:30: already Thursday
    expect(fxDateOf(Date.parse('2026-11-27T22:30:00Z'))).toBeNull(); // Fri 17:30: the weekend
    expect(fxDateOf(Date.parse('2026-11-29T22:30:00Z'))).toBe('2026-11-30'); // Sun 17:30: Monday
    expect(iso(fxSessionOf('2026-11-30').open)).toBe('2026-11-29T22:00:00.000Z');
    expect(iso(fxSessionOf('2026-11-30').close)).toBe('2026-11-30T22:00:00.000Z');
    expect(iso(fxSessionOf('2026-07-13').open)).toBe('2026-07-12T21:00:00.000Z'); // summer time
  });

  it('shows the Friday over the weekend', () => {
    expect(lastFxDay(Date.parse('2026-11-28T15:00:00Z')).date).toBe('2026-11-27');
    expect(lastFxDay(Date.parse('2026-11-29T21:00:00Z')).date).toBe('2026-11-27'); // Sunday 16:00, not yet open
    expect(lastFxDay(Date.parse('2026-11-30T03:00:00Z')).date).toBe('2026-11-30');
  });
});

describe('CME contract months', () => {
  const on = (date: string) => Date.parse(`${date}T12:00:00Z`);
  it('reads the two nearest quarterly months, moving on at the last trading day', () => {
    expect(futuresTickers('6E', 'quarterly', on('2026-12-04'))).toEqual(['6EZ26.CME', '6EH27.CME']);
    expect(futuresTickers('6E', 'quarterly', on('2026-12-13'))).toEqual(['6EZ26.CME', '6EH27.CME']);
    expect(futuresTickers('6E', 'quarterly', on('2026-12-14'))).toEqual(['6EH27.CME', '6EM27.CME']); // Monday before the third Wednesday
    expect(futuresTickers('6J', 'quarterly', on('2027-03-15'))).toEqual(['6JM27.CME', '6JU27.CME']);
  });

  it('reads monthly Brazilian real futures, which stop at the end of the month before', () => {
    expect(futuresTickers('6L', 'monthly', on('2026-12-04'))).toEqual(['6LF27.CME', '6LG27.CME']);
    expect(futuresTickers('6L', 'monthly', on('2026-12-31'))).toEqual(['6LG27.CME', '6LH27.CME']);
  });

  it('knows which futures and positioning each pair reads', () => {
    const pair = (s: string) => FX_PAIRS.find(p => p.symbol === s)!;
    expect(volumeLegs(pair('EURUSD'))).toEqual(['EUR']);
    expect(volumeLegs(pair('USDJPY'))).toEqual(['JPY']);
    expect(volumeLegs(pair('EURJPY'))).toEqual(['EUR', 'JPY']);
    expect(volumeLegs(pair('DXY'))).toEqual(['EUR', 'JPY', 'GBP', 'CAD', 'CHF']);
    expect(positioningLegs(pair('USDJPY'))).toEqual([{ currency: 'JPY', side: -1 }]);
    expect(positioningLegs(pair('EURJPY'))).toEqual([{ currency: 'EUR', side: 1 }, { currency: 'JPY', side: -1 }]);
    expect(positioningLegs(pair('DXY'))).toEqual([{ currency: 'USD', side: 1 }]);
  });
});

/** A forex board measured over one FX day, with every pair moving in a straight line. */
const DATE = '2026-11-25';
const SESSION = fxSessionOf(DATE);
const N = 120; // ten hours of bars
const ASOF = SESSION.open + N * BAR;

function pair(symbol: string, from: number, to: number, o: Partial<AssetSeries> & { vol?: number; usual?: number } = {}): AssetSeries {
  const { vol = 100, usual = 100, ...rest } = o;
  const base = symbol === 'DXY' ? 'USD' : symbol.slice(0, 3);
  const candles: Candle[] = Array.from({ length: N }, (_, i) => {
    const c = from + ((to - from) * (i + 1)) / N;
    return { t: SESSION.open + i * BAR, o: c, h: c, l: c, c, v: vol };
  });
  return {
    symbol, name: symbol, sector: base, group: 'major', candles, prevClose: from, avgSlotVol: new Array(288).fill(usual), decimals: 5,
    benchmarkBeta: symbol === 'DXY' || base === 'USD' ? 1 : symbol.endsWith('USD') ? -1 : 0, volumeFrom: [base === 'USD' ? symbol.slice(3) : base], ...rest,
  };
}

const forexFile = (assets: AssetSeries[]): MarketData => ({ market: 'forex', source: 'test', live: true, marketOpen: true, asOf: ASOF, session: SESSION, sessionDate: DATE, benchmark: 'DXY', assets });
const funds = (...legs: Array<[string, 1 | -1, number]>): FxPositioning => ({ weekTo: '2026-11-17', legs: legs.map(([currency, side, netChangePct]) => ({ currency, side, netChangePct, netPct: 0 })) });

describe('forex readings', () => {
  const flow = buildFlow(forexFile([
    pair('DXY', 100, 100.5),
    pair('USDJPY', 150, 151, { vol: 50, positioning: funds(['JPY', -1, 2]) }), // dollar up, light volume, funds bought yen
    pair('USDCHF', 0.88, 0.884),
    pair('EURUSD', 1.1, 1.09, { vol: 200, positioning: funds(['EUR', 1, -1]) }), // dollar up, heavy volume, funds sold euros
    pair('AUDUSD', 0.66, 0.665), // up against a rising dollar
    pair('EURJPY', 165, 166, { volumeFrom: ['EUR', 'JPY'], positioning: funds(['EUR', 1, 1], ['JPY', -1, 3]) }),
  ]), 'day');
  const by = Object.fromEntries(flow.assets.map(a => [a.symbol, a]));
  const check = (symbol: string, id: string) => by[symbol].checks.find(c => c.id === id)!;

  it('measures the day from the 17:00 New York close and reads build-up from futures volume', () => {
    expect(by.EURUSD.base).toBe(1.1);
    expect(by.EURUSD.changePct).toBeCloseTo(-0.909, 2);
    expect(by.EURUSD.rvol).toBeCloseTo(2);
    expect(by.EURUSD.buildUp.code).toBe('DISTRIBUTION');
    expect(by.USDJPY.buildUp.code).toBe('DRIFT_UP');
    expect(check('EURUSD', 'fresh')).toMatchObject({ label: 'Heavy futures volume behind the move', pass: true });
    expect(check('EURUSD', 'fresh').note).toContain('CME EUR futures');
    expect(check('EURJPY', 'fresh').note).toContain('CME EUR and JPY futures');
    expect(by.EURUSD.decimals).toBe(5);
    expect(by.EURUSD.fx?.volumeUsd).toBe(200 * N);
  });

  it('asks the dollar the right way round, and not at all for a cross', () => {
    expect(check('USDJPY', 'market').pass).toBe(true); // rises with the dollar
    expect(check('EURUSD', 'market').pass).toBe(true); // falls as the dollar rises
    expect(check('AUDUSD', 'market').pass).toBe(false); // rose against a rising dollar
    expect(check('EURUSD', 'market').note).toContain('rises when the dollar falls');
    expect(check('EURJPY', 'market').pass).toBeNull();
    expect(check('EURJPY', 'market').note).toBe('no US dollar in this pair');
    expect(by.EURJPY.checksCounted).toBe(3); // neither the dollar nor (two EUR pairs) the sector can say
  });

  it('reads hedge funds per currency: buying the quote currency is selling the pair', () => {
    expect(check('EURUSD', 'flow').pass).toBe(true); // funds sold euros, the pair fell
    expect(check('USDJPY', 'flow').pass).toBe(false); // funds bought yen, the pair rose
    expect(check('EURJPY', 'flow').pass).toBe(false); // they bought more yen than euros
    expect(check('EURJPY', 'flow').note).toContain('EUR +1.0%, JPY +3.0%');
    expect(check('AUDUSD', 'flow').pass).toBeNull();
  });

  it('groups pairs by base currency, so the sector check asks if the move is that currency\'s', () => {
    expect(flow.sectors.find(s => s.id === 'USD')?.label).toBe('Dollar (USD)');
    expect(check('USDJPY', 'sector')).toMatchObject({ label: 'USD agrees across its pairs', pass: true });
    expect(check('EURUSD', 'sector').pass).toBeNull(); // two EUR pairs: too few to say
    expect(flow.end).toBe(SESSION.close); // the day window spans the whole FX day
  });

  it('compares a window that crosses 17:00 with its own time of day, and leaves out bars with no volume yet', () => {
    // Three hours before the open and one after; the last hours of the FX day usually trade twice as much.
    const usual = Array.from({ length: 288 }, (_, s) => (s >= 252 ? 100 : 50));
    const candles: Candle[] = Array.from({ length: 48 }, (_, i) => ({ t: SESSION.open + (i - 36) * BAR, o: 1, h: 1, l: 1, c: 1 + i * 1e-4, v: 100 }));
    const asset = (volumeUntil: number | null): AssetSeries => ({ ...pair('EURUSD', 1, 1.005), candles, avgSlotVol: usual, volumeUntil });
    const asOf = SESSION.open + 12 * BAR;
    const read = (a: AssetSeries) => buildFlow({ ...forexFile([a]), asOf }, '4h').assets[0].rvol;
    expect(read(asset(null))).toBeCloseTo(4800 / 4200);
    expect(read(asset(asOf - 2 * BAR))).toBeCloseTo(4600 / 4100);
  });
});

describe('demo forex market', () => {
  const FRIDAY = Date.parse('2026-11-06T18:45:00Z');

  it('builds a full board of pairs that move together like currencies', () => {
    const data = demoForex(FRIDAY);
    expect(data.marketOpen).toBe(true);
    expect(data.sessionDate).toBe('2026-11-06');
    const flow = buildFlow(data, 'day');
    expect(flow.assets.length).toBe(FX_PAIRS.length);
    expect(flow.benchmark?.symbol).toBe('DXY');
    expect(flow.sectors.map(s => s.id).sort()).toEqual(['AUD', 'CAD', 'CHF', 'EUR', 'GBP', 'NZD', 'USD']);
    const eu = flow.assets.find(a => a.symbol === 'EURUSD')!;
    const ej = flow.assets.find(a => a.symbol === 'EURJPY')!;
    const uj = flow.assets.find(a => a.symbol === 'USDJPY')!;
    expect(ej.price).toBeCloseTo(eu.price * uj.price, 2); // a cross is its two legs
    expect(['ACCUMULATION', 'DRIFT_UP', 'DISTRIBUTION', 'DRIFT_DOWN', 'NEUTRAL']).toContain(eu.buildUp.code);
    expect(eu.rvol).not.toBeNull();
    expect(eu.fx?.positioning?.legs[0].currency).toBe('EUR');
    expect(flow.assets.filter(a => a.support || a.resistance).length).toBeGreaterThan(10);
    for (const w of ['4h', '1h'] as const) expect(buildFlow(data, w).assets.length).toBe(FX_PAIRS.length);
  });

  it('is deterministic, and grows without rewriting the past', () => {
    const a = demoForex(FRIDAY);
    const later = demoForex(FRIDAY + 30 * 60_000);
    const eu = (d: MarketData) => d.assets.find(x => x.symbol === 'EURUSD')!.candles;
    expect(buildFlow(a, '4h').assets.map(x => x.changePct)).toEqual(buildFlow(demoForex(FRIDAY), '4h').assets.map(x => x.changePct));
    expect(eu(later).slice(0, eu(a).length)).toEqual(eu(a));
  });

  it('shows Friday over the weekend, with the market closed', () => {
    const data = demoForex(Date.parse('2026-11-07T15:00:00Z'));
    expect(data.marketOpen).toBe(false);
    expect(data.sessionDate).toBe('2026-11-06');
    expect(data.asOf).toBe(fxSessionOf('2026-11-06').close);
  });

  it('offers the majors, the majors with their crosses, and everything', () => {
    const data = demoForex(FRIDAY);
    expect(selectUniverse(data, 'majors').size).toBe(8);
    expect(selectUniverse(data, 'g10').size).toBe(29);
    expect(selectUniverse(data, 'all').size).toBe(32);
  });

  it('writes a forex brief and JSON with the futures and positioning behind each reading', () => {
    const flow = buildFlow(demoForex(FRIDAY), 'day');
    const text = boardText(flow, { universe: 'All' });
    expect(text).toContain('GLOBAL ORDER FLOW: FOREX');
    expect(text).toContain('CURRENCIES');
    expect(text).toContain('not investment advice');
    const json = boardJson(flow, { universe: 'All' }) as { strongest: { bullish: Array<Record<string, unknown>> } };
    const top = json.strongest.bullish[0] ?? (boardJson(flow, { universe: 'All' }) as unknown as { bearish: Array<Record<string, unknown>> }).bearish[0];
    expect(top).toHaveProperty('volumeFrom');
    expect(top).toHaveProperty('hedgeFunds');
  });
});
