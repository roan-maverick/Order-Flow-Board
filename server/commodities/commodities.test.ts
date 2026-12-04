import { afterEach, describe, expect, it, vi } from 'vitest';
import { assembleCommodities, settlementOn, type ContractBars } from './assemble';
import { parseDisaggregated } from './cftc';
import { CommoditiesEngine } from './engine';
import { COMMODITIES } from '../../src/data/commodities';
import { cmeSessionOf } from '../../src/data/time';
import { buildFlow } from '../../src/model/flow';
import type { Candle } from '../../src/data/types';

const BAR = 300_000;

/** 5-minute bars through CME days: `slots` bars from slot `from` (slot 0 = 18:00 New York the evening before). */
function cmeBars(dates: string[], price: (day: number, slot: number) => number, v: (day: number, slot: number) => number, slots = 276, from = 0): Candle[] {
  const out: Candle[] = [];
  dates.forEach((date, d) => {
    const open = cmeSessionOf(date).open;
    for (let s = from; s < from + slots; s++) {
      const c = price(d, s);
      out.push({ t: open + s * BAR, o: c, h: c, l: c, c, v: v(d, s) });
    }
  });
  return out;
}

describe('commodities assembly', () => {
  const prior = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27'];
  const today = '2026-11-30'; // Monday: its CME day opens Sunday 18:00 New York
  const days = [...prior, today];
  const now = cmeSessionOf(today).open + 30 * BAR; // Sunday 20:30 New York
  const thanksgiving = (d: number) => d === 3;
  const upTo = (bars: Candle[]) => bars.filter(b => b.t < now);

  // Gold: December is in delivery and thin, February is where the trading is. On today's 6th bar December prints a block.
  const gcz = upTo(cmeBars(days, () => 4000, (d, s) => (d === 5 && s === 5 ? 50 : 1)));
  const gcg = upTo(cmeBars(days, (d, s) => 4010 + d + s * 0.01, d => (thanksgiving(d) ? 1 : 10)));
  // Corn: December traded more on Friday, but only March has opened today (grains open at 20:00 New York, slot 24).
  const zcz = cmeBars(prior, () => 450, () => 30, 211, 24);
  const zch = upTo(cmeBars(days, () => 460, () => 10, 211, 24));
  // WTI: no settlement from Yahoo yet. Cattle: opens at 09:30 New York, not yet.
  const cl = upTo(cmeBars(days, (_, s) => 80 + s * 0.001, () => 100));
  const le = cmeBars(prior, () => 220, () => 50, 55, 186);
  const daily: Candle[] = [
    { t: Date.parse('2026-11-26T05:00:00Z'), o: 0, h: 0, l: 0, c: 4001, v: 0 },
    { t: Date.parse('2026-11-27T14:30:00Z'), o: 0, h: 0, l: 0, c: 4005.4, v: 0 }, // Friday's settlement (a half day)
    { t: now - BAR, o: 0, h: 0, l: 0, c: 4099, v: 0 }, // today, still trading
  ];
  const contracts = new Map<string, ContractBars[]>([
    ['GOLD', [{ ticker: 'GCZ26.CMX', bars: gcz }, { ticker: 'GCG27.CMX', bars: gcg, daily }]],
    ['CORN', [{ ticker: 'ZCZ26.CBT', bars: zcz }, { ticker: 'ZCH27.CBT', bars: zch }]],
    ['WTI', [{ ticker: 'CLF27.NYM', bars: cl }, { ticker: 'CLG27.NYM', bars: [] }]],
    ['CATTLE', [{ ticker: 'LEZ26.CME', bars: le }, { ticker: 'LEG27.CME', bars: [] }]],
  ]);
  const dxy = upTo(cmeBars(days, d => 99 + d * 0.1, () => 0));
  const managedMoney = new Map([
    ['GOLD', { weekTo: '2026-11-24', netChangePct: 1.23456, netPct: 27.1 }],
    ['WTI', { weekTo: '2026-10-20', netChangePct: 3.4, netPct: 1.6 }], // six weeks old: too stale to read
  ]);
  const data = assembleCommodities({ now, contracts, dxy, managedMoney })!;
  const by = Object.fromEntries(data.assets.map(a => [a.symbol, a]));

  it('shows the latest CME day, with the market open', () => {
    expect(data.market).toBe('commodities');
    expect(data.sessionDate).toBe(today);
    expect(data.session).toEqual(cmeSessionOf(today));
    expect(data.marketOpen).toBe(true);
    expect(data.asOf).toBe(now);
    expect(data.benchmark).toBe('DXY');
    expect(data.assets[0].symbol).toBe('DXY');
  });

  it('reads the price from the month that traded more the day before, and the volume from the busier month bar by bar', () => {
    expect(by.GOLD.contract).toBe('GCG27');
    expect(by.GOLD.venue).toBe('COMEX');
    expect(by.GOLD.multiplier).toBe(100);
    expect(by.GOLD.candles.length).toBe(276 + 30); // Friday and today
    expect(by.GOLD.candles.at(-1)!.c).toBeCloseTo(4015 + 29 * 0.01);
    const todayBars = by.GOLD.candles.slice(276);
    expect(todayBars[0].v).toBe(10);
    expect(todayBars[5].v).toBe(50); // December's block
    expect(by.CORN.contract).toBe('ZCH27'); // December led on Friday but has not traded today
  });

  it('measures the day from the settlement, or the last trade when there is none', () => {
    expect(by.GOLD.prevClose).toBe(4005.4); // not today's running daily bar
    expect(by.WTI.prevClose).toBeCloseTo(80 + 275 * 0.001);
  });

  it('leaves out a market that has not opened yet today', () => {
    expect(by.CATTLE).toBeUndefined();
    expect(data.assets.map(a => a.symbol)).toEqual(['DXY', 'GOLD', 'WTI', 'CORN']);
  });

  it('learns the usual pace of each slot from ordinary days, leaving out the holiday', () => {
    expect(by.GOLD.avgSlotVol!.length).toBe(288);
    expect(by.GOLD.avgSlotVol![100]).toBe(10);
    expect(by.GOLD.avgSlotVol![280]).toBe(0); // the daily break
    expect(by.CORN.avgSlotVol![10]).toBe(0); // grains have not opened yet at 18:50
  });

  it('carries managed money while it is recent, and the dollar link', () => {
    expect(by.GOLD.managedMoney).toEqual({ weekTo: '2026-11-24', netChangePct: 1.235, netPct: 27.1 });
    expect(by.WTI.managedMoney).toBeNull();
    expect(by.GOLD.benchmarkBeta).toBe(-1);
    expect(by.DXY.candles.every(c => c.v === 0)).toBe(true);
    expect(by.DXY.prevClose).toBeCloseTo(99.4);
  });

  it('reads the weekend and the daily break as closed', () => {
    expect(assembleCommodities({ now: Date.parse('2026-12-05T15:00:00Z'), contracts, dxy, managedMoney })!.marketOpen).toBe(false);
    const friday = new Map([...contracts].map(([k, months]) => [k, months.map(m => ({ ...m, bars: m.bars.filter(b => b.t < cmeSessionOf('2026-11-27').close) }))]));
    const inBreak = assembleCommodities({ now: cmeSessionOf('2026-11-27').close + 10 * 60_000, contracts: friday, dxy, managedMoney: null })!;
    expect(inBreak.sessionDate).toBe('2026-11-27');
    expect(inBreak.marketOpen).toBe(false);
  });

  it('finds a settlement by its New York date, before the day shown opened', () => {
    const open = cmeSessionOf(today).open;
    expect(settlementOn(daily, '2026-11-26', open)).toBe(4001);
    expect(settlementOn(daily, '2026-11-29', open)).toBeNull(); // the running bar is not a settlement
    expect(settlementOn(undefined, '2026-11-27', open)).toBeNull();
  });
});

describe('CFTC managed money', () => {
  it('reads managed money\'s weekly change as a share of open interest, newest report first', () => {
    const map = parseDisaggregated([
      { cftc_contract_market_code: '088691', report_date_as_yyyy_mm_dd: '2026-11-24T00:00:00.000', open_interest_all: '373563', m_money_positions_long_all: '122882', m_money_positions_short_all: '21471', change_in_m_money_long_all: '888', change_in_m_money_short_all: '2419' },
      { cftc_contract_market_code: '088691', report_date_as_yyyy_mm_dd: '2026-11-17T00:00:00.000', open_interest_all: '370000', m_money_positions_long_all: '1', m_money_positions_short_all: '1', change_in_m_money_long_all: '0', change_in_m_money_short_all: '0' },
      { cftc_contract_market_code: '067651', report_date_as_yyyy_mm_dd: '2026-11-24T00:00:00.000', open_interest_all: '1823549', m_money_positions_long_all: '147143', m_money_positions_short_all: '135229' }, // no change figures
      { cftc_contract_market_code: '06765T', report_date_as_yyyy_mm_dd: '2026-11-24T00:00:00.000', open_interest_all: '218964', m_money_positions_long_all: '4754', m_money_positions_short_all: '0', change_in_m_money_long_all: '255', change_in_m_money_short_all: '0' }, // NYMEX Brent: not read
    ]);
    expect([...map.keys()]).toEqual(['GOLD']);
    expect(map.get('GOLD')!.weekTo).toBe('2026-11-24');
    expect(map.get('GOLD')!.netChangePct).toBeCloseTo(((888 - 2419) / 373563) * 100);
    expect(map.get('GOLD')!.netPct).toBeCloseTo(((122882 - 21471) / 373563) * 100);
  });
});

/** Responses shaped like Yahoo's chart endpoint and the CFTC's open-data API. */
function mockVenues(requests: string[]) {
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
    const url = new URL(String(input));
    requests.push(url.toString());
    if (url.host === 'publicreporting.cftc.gov') {
      return Response.json([
        { cftc_contract_market_code: '088691', report_date_as_yyyy_mm_dd: '2026-11-24T00:00:00.000', open_interest_all: '400000', m_money_positions_long_all: '100000', m_money_positions_short_all: '20000', change_in_m_money_long_all: '4000', change_in_m_money_short_all: '0' },
      ]);
    }
    const ticker = decodeURIComponent(url.pathname.split('/').pop()!);
    const price = ticker === 'DX-Y.NYB' ? 99 : 100;
    if (url.searchParams.get('interval') === '1d') {
      const timestamp = Array.from({ length: 10 }, (_, i) => Date.parse('2026-11-23T05:00:00Z') / 1000 + i * 86_400);
      const close = timestamp.map(() => price * 1.001);
      return Response.json({ chart: { result: [{ meta: {}, timestamp, indicators: { quote: [{ open: close, high: close, low: close, close, volume: close.map(() => 0) }] } }], error: null } });
    }
    const from = Number(url.searchParams.get('period1')) * 1000;
    const to = Number(url.searchParams.get('period2')) * 1000;
    const timestamp: number[] = [];
    for (let t = Math.ceil(from / BAR) * BAR; t <= to - BAR; t += BAR) timestamp.push(t / 1000);
    const close = timestamp.map((_, i) => price * (1 + i * 1e-6));
    // February, March and January months trade twice as much as the others.
    const busy = /^[A-Z]{2}[FGH]\d\d\./.test(ticker) ? 20 : 10;
    return Response.json({ chart: { result: [{ meta: {}, timestamp, indicators: { quote: [{ open: close, high: close, low: close, close, volume: timestamp.map(() => (ticker === 'DX-Y.NYB' ? 0 : busy)) }] } }], error: null } });
  }));
}

describe('commodities engine (mocked sources)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('loads two months of every commodity, their settlements, the dollar index and the CFTC report, then refreshes only the recent hours', async () => {
    const requests: string[] = [];
    mockVenues(requests);
    const now = Date.parse('2026-12-02T15:00:00Z'); // Wednesday 10:00 New York: everything trades
    const engine = new CommoditiesEngine({ refreshMinutes: 2, positioning: true, concurrency: 8, log: () => {} });
    await engine.refresh(now);
    const yahoo = requests.filter(u => u.includes('finance.yahoo.com'));
    const tickers = yahoo.filter(u => !u.includes('interval=1d')).map(u => decodeURIComponent(new URL(u).pathname.split('/').pop()!));
    expect(tickers).toEqual(expect.arrayContaining(['GCZ26.CMX', 'GCG27.CMX', 'CLF27.NYM', 'ZCH27.CBT', 'SBH27.NYB', 'LEG27.CME', 'DX-Y.NYB']));
    expect(tickers.length).toBe(COMMODITIES.length * 2 + 1);
    expect(yahoo.filter(u => u.includes('interval=1d')).length).toBe(COMMODITIES.length * 2);
    expect(requests.filter(u => u.includes('72hh-3qpy')).length).toBe(1);

    const data = engine.marketData(now)!;
    expect(data.assets.length).toBe(COMMODITIES.length + 1);
    expect(data.marketOpen).toBe(true);
    expect(engine.status.positioningWeek).toBe('2026-11-24');
    const gold = data.assets.find(a => a.symbol === 'GOLD')!;
    expect(gold.contract).toBe('GCG27');
    expect(gold.prevClose).toBeCloseTo(100.1); // the settlement from the daily bars
    expect(gold.managedMoney?.netChangePct).toBeCloseTo(1);
    expect(buildFlow(data, 'day').assets.find(a => a.symbol === 'GOLD')!.rvol).toBeCloseTo(1, 1);

    requests.length = 0;
    await engine.refresh(now + 2 * 60_000);
    const spans = requests.map(u => Number(new URL(u).searchParams.get('period2')) - Number(new URL(u).searchParams.get('period1')));
    expect(Math.max(...spans)).toBeLessThanOrEqual(3 * 3600 + 200); // the last three hours, not the whole history again
    expect(requests.some(u => u.includes('interval=1d'))).toBe(false); // settlements: hourly
    expect(requests.some(u => u.includes('cftc.gov'))).toBe(false); // weekly data: not every round

    requests.length = 0;
    await engine.refresh(now + 61 * 60_000);
    expect(requests.filter(u => u.includes('interval=1d')).length).toBe(COMMODITIES.length * 2);
  });
});
