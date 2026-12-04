import { afterEach, describe, expect, it, vi } from 'vitest';
import { assembleForex, futuresVolume } from './assemble';
import { parseTff } from './cftc';
import { ForexEngine } from './engine';
import { FX_PAIRS } from '../../src/data/forex';
import { fxSessionOf } from '../../src/data/time';
import { buildFlow } from '../../src/model/flow';
import type { Candle } from '../../src/data/types';

const BAR = 300_000;

/** 5-minute bars through whole FX days (or the first `slots` of each). */
function fxBars(dates: string[], price: (day: number, slot: number) => number, v: (day: number, slot: number) => number = () => 0, slots = 288): Candle[] {
  const out: Candle[] = [];
  dates.forEach((date, d) => {
    const open = fxSessionOf(date).open;
    for (let s = 0; s < slots; s++) {
      const c = price(d, s);
      out.push({ t: open + s * BAR, o: c, h: c, l: c, c, v: v(d, s) });
    }
  });
  return out;
}

describe('forex assembly', () => {
  const prior = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27'];
  const today = '2026-11-30'; // Monday: its FX day opens Sunday 17:00 New York
  const now = fxSessionOf(today).open + 30 * BAR;
  // Yahoo keeps quoting spot for a couple of hours after Friday's close: those bars belong to no FX day.
  const weekend: Candle[] = [0, 1, 2].map(i => ({ t: fxSessionOf('2026-11-27').close + i * BAR, o: 9, h: 9, l: 9, c: 9, v: 0 }));
  const spot = new Map<string, Candle[]>([
    ['EURUSD', [...fxBars(prior, d => 1.1 + d * 0.001), ...weekend, ...fxBars([today], (_, s) => 1.105 + s * 1e-5, undefined, 30)]],
    ['EURJPY', [...fxBars(prior, () => 170), ...fxBars([today], () => 171, undefined, 30)]],
    ['DXY', [...fxBars(prior, () => 100), ...fxBars([today], () => 99.5, undefined, 30)]],
  ]);
  // Euro futures: 10 contracts a bar in the front month; Thanksgiving Thursday (the 26th) barely trades;
  // on today's 6th bar the next month is the busier one. Today's futures run two bars behind spot.
  const holiday = (d: number) => d === 3;
  const front = [...fxBars(prior, () => 1.1, d => (holiday(d) ? 1 : 10)), ...fxBars([today], () => 1.1, () => 10, 28)];
  const next = [...fxBars(prior, () => 1.1, () => 2), ...fxBars([today], () => 1.1, (_, s) => (s === 5 ? 50 : 2), 28)];
  const yen = fxBars([...prior, today], () => 0.0066, () => 20, 288).filter(c => c.t < fxSessionOf(today).open + 28 * BAR);
  const futures = new Map([['EUR', [front, next]], ['JPY', [yen, []]]]);
  const positioning = new Map([
    ['EUR', { weekTo: '2026-11-24', netChangePct: 2.2, netPct: -6.1 }],
    ['JPY', { weekTo: '2026-10-20', netChangePct: 3.4, netPct: -1.6 }], // six weeks old: too stale to read
  ]);
  const data = assembleForex({ now, spot, futures, positioning })!;
  const by = Object.fromEntries(data.assets.map(a => [a.symbol, a]));
  const EUR = 125_000 * 1.1; // US dollars per euro contract

  it('shows the latest FX day, measured from the 17:00 New York close, without weekend bars', () => {
    expect(data.market).toBe('forex');
    expect(data.sessionDate).toBe(today);
    expect(data.session).toEqual(fxSessionOf(today));
    expect(data.marketOpen).toBe(true);
    expect(data.benchmark).toBe('DXY');
    expect(by.EURUSD.candles.length).toBe(288 + 30); // Friday + today
    expect(by.EURUSD.candles[0].t).toBe(fxSessionOf('2026-11-27').open);
    expect(by.EURUSD.prevClose).toBeCloseTo(1.104); // Friday's 17:00 close, not the weekend quote
    expect(by.EURUSD.candles.some(c => c.c === 9)).toBe(false);
    expect(data.asOf).toBe(now);
  });

  it('puts the futures volume of the pair\'s currencies on every bar, in dollars, following the busier month', () => {
    const bars = by.EURUSD.candles.slice(288);
    expect(bars[0].v).toBe(Math.round(10 * EUR));
    expect(bars[5].v).toBe(Math.round(50 * EUR)); // the next month traded more in this bar
    expect(by.EURUSD.volumeFrom).toEqual(['EUR']);
    expect(by.EURJPY.volumeFrom).toEqual(['EUR', 'JPY']);
    expect(by.EURJPY.candles[288].v).toBe(Math.round(10 * EUR + 20 * 12_500_000 * 0.0066));
    expect(by.DXY.volumeFrom).toEqual(['EUR', 'JPY']); // its components that are loaded
    expect(by.EURUSD.volumeUntil).toBe(fxSessionOf(today).open + 28 * BAR);
    expect(by.EURUSD.candles.at(-1)!.v).toBe(0); // the futures have not printed this bar yet
  });

  it('learns the usual pace from ordinary days, leaving out the holiday', () => {
    expect(by.EURUSD.avgSlotVol!.length).toBe(288);
    expect(by.EURUSD.avgSlotVol![100]).toBe(Math.round(10 * EUR));
  });

  it('carries hedge funds\' positioning while it is recent, and says which way each currency lifts the pair', () => {
    expect(by.EURUSD.positioning).toEqual({ weekTo: '2026-11-24', legs: [{ currency: 'EUR', side: 1, netChangePct: 2.2, netPct: -6.1 }] });
    expect(by.EURJPY.positioning).toBeNull();
    expect(by.EURUSD.benchmarkBeta).toBe(-1);
    expect(by.EURJPY.benchmarkBeta).toBe(0);
    expect(by.EURUSD.decimals).toBe(5);
  });

  it('reads a closed market as the last FX day', () => {
    const sat = assembleForex({ now: Date.parse('2026-12-05T15:00:00Z'), spot, futures, positioning })!;
    expect(sat.marketOpen).toBe(false);
  });

  it('takes the busier contract month bar by bar', () => {
    const v = futuresVolume('EUR', [[{ t: 0, o: 1, h: 1, l: 1, c: 1, v: 5 }], [{ t: 0, o: 1, h: 1, l: 1, c: 1, v: 7 }, { t: BAR, o: 1, h: 1, l: 1, c: 1, v: 1 }]])!;
    expect(v.byBar.get(0)).toBe(7 * 125_000);
    expect(v.until).toBe(2 * BAR);
    expect(futuresVolume('USD', [])).toBeNull();
  });
});

describe('CFTC positioning', () => {
  it('reads leveraged funds\' weekly change as a share of open interest, newest report first', () => {
    const map = parseTff([
      { cftc_contract_market_code: '099741', report_date_as_yyyy_mm_dd: '2026-11-24T00:00:00.000', open_interest_all: '926089', lev_money_positions_long: '125272', lev_money_positions_short: '181495', change_in_lev_money_long: '8779', change_in_lev_money_short: '-11585' },
      { cftc_contract_market_code: '099741', report_date_as_yyyy_mm_dd: '2026-11-17T00:00:00.000', open_interest_all: '900000', lev_money_positions_long: '1', lev_money_positions_short: '1', change_in_lev_money_long: '0', change_in_lev_money_short: '0' },
      { cftc_contract_market_code: '097741', report_date_as_yyyy_mm_dd: '2026-11-24T00:00:00.000', open_interest_all: '0', lev_money_positions_long: '1', lev_money_positions_short: '1', change_in_lev_money_long: '1', change_in_lev_money_short: '1' },
      { cftc_contract_market_code: '999999', report_date_as_yyyy_mm_dd: '2026-11-24T00:00:00.000', open_interest_all: '5', lev_money_positions_long: '1', lev_money_positions_short: '1', change_in_lev_money_long: '1', change_in_lev_money_short: '1' },
    ]);
    expect([...map.keys()]).toEqual(['EUR']); // no open interest for JPY, an unknown code skipped
    expect(map.get('EUR')!.weekTo).toBe('2026-11-24');
    expect(map.get('EUR')!.netChangePct).toBeCloseTo(((8779 + 11585) / 926089) * 100);
    expect(map.get('EUR')!.netPct).toBeCloseTo(((125272 - 181495) / 926089) * 100);
  });
});

/** Responses shaped like Yahoo's chart endpoint and the CFTC's open-data API. */
function mockVenues(requests: string[]) {
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
    const url = new URL(String(input));
    requests.push(url.toString());
    if (url.host === 'publicreporting.cftc.gov') {
      return Response.json([
        { cftc_contract_market_code: '099741', report_date_as_yyyy_mm_dd: '2026-11-24T00:00:00.000', open_interest_all: '900000', lev_money_positions_long: '100', lev_money_positions_short: '50', change_in_lev_money_long: '9000', change_in_lev_money_short: '0' },
      ]);
    }
    const ticker = decodeURIComponent(url.pathname.split('/').pop()!);
    const from = Number(url.searchParams.get('period1')) * 1000;
    const to = Number(url.searchParams.get('period2')) * 1000;
    const isFuture = ticker.endsWith('.CME');
    const timestamp: number[] = [];
    for (let t = Math.ceil(from / BAR) * BAR; t <= to - BAR; t += BAR) timestamp.push(t / 1000);
    const price = ticker === 'DX-Y.NYB' ? 100 : ticker.includes('JPY') && !isFuture ? 155 : 1.1;
    const close = timestamp.map((_, i) => price * (1 + i * 1e-6));
    return Response.json({ chart: { result: [{ meta: {}, timestamp, indicators: { quote: [{ open: close, high: close, low: close, close, volume: timestamp.map(() => (isFuture ? 10 : 0)) }] } }], error: null } });
  }));
}

describe('forex engine (mocked sources)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('loads every pair, the two nearest futures of each currency and the CFTC report, then refreshes only the recent hours', async () => {
    const requests: string[] = [];
    mockVenues(requests);
    const now = Date.parse('2026-12-02T15:00:00Z'); // Wednesday 10:00 New York
    const engine = new ForexEngine({ refreshMinutes: 2, positioning: true, concurrency: 8, log: () => {} });
    await engine.refresh(now);
    const tickers = requests.filter(u => u.includes('finance.yahoo.com')).map(u => decodeURIComponent(new URL(u).pathname.split('/').pop()!));
    expect(tickers).toContain('EURUSD=X');
    expect(tickers).toContain('DX-Y.NYB');
    expect(tickers).toEqual(expect.arrayContaining(['6EZ26.CME', '6EH27.CME', '6LF27.CME', '6LG27.CME']));
    expect(requests.filter(u => u.includes('cftc.gov')).length).toBe(1);

    const data = engine.marketData(now)!;
    expect(data.assets.length).toBe(FX_PAIRS.length);
    expect(data.marketOpen).toBe(true);
    expect(engine.status.positioningWeek).toBe('2026-11-24');
    const eu = data.assets.find(a => a.symbol === 'EURUSD')!;
    expect(eu.volumeFrom).toEqual(['EUR']);
    expect(eu.positioning?.legs[0].netChangePct).toBeCloseTo(1);
    const flow = buildFlow(data, 'day');
    expect(flow.assets.find(a => a.symbol === 'EURUSD')!.rvol).toBeCloseTo(1, 1);

    requests.length = 0;
    await engine.refresh(now + 2 * 60_000);
    const spans = requests.map(u => Number(new URL(u).searchParams.get('period2')) - Number(new URL(u).searchParams.get('period1')));
    expect(Math.max(...spans)).toBeLessThanOrEqual(3 * 3600 + 200); // the last three hours, not the whole history again
    expect(requests.some(u => u.includes('cftc.gov'))).toBe(false); // weekly data: not every round
  });
});
