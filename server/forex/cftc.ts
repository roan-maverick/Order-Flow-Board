import { FX_CURRENCIES } from '../../src/data/forex';
import { getJson, type RequestStats } from '../http';

/**
 * Hedge funds' positioning in each currency future, from the CFTC's weekly Traders in
 * Financial Futures report (its public open-data API; no key needed). "Leveraged funds" are
 * hedge funds and CTAs: the speculative money. Positions are as of Tuesday and published on
 * Friday, so this is the slow money of last week, not today's flow.
 */
export const CFTC_TFF_URL = 'https://publicreporting.cftc.gov/resource/gpe5-46if.json';

export interface CurrencyPositioning {
  weekTo: string;
  /** Leveraged funds' net position (long − short) change over the week, % of the future's open interest. */
  netChangePct: number;
  /** Their net position now, % of open interest. */
  netPct: number;
}

interface TffRow {
  cftc_contract_market_code?: string;
  report_date_as_yyyy_mm_dd?: string;
  open_interest_all?: string;
  lev_money_positions_long?: string;
  lev_money_positions_short?: string;
  change_in_lev_money_long?: string;
  change_in_lev_money_short?: string;
}

/** The latest report per currency. Rows come newest first. */
export function parseTff(rows: TffRow[]): Map<string, CurrencyPositioning> {
  const byCode = new Map(Object.values(FX_CURRENCIES).filter(c => c.cftc).map(c => [c.cftc!, c.code]));
  const out = new Map<string, CurrencyPositioning>();
  for (const r of rows) {
    const currency = byCode.get(r.cftc_contract_market_code ?? '');
    if (!currency || out.has(currency)) continue;
    const oi = Number(r.open_interest_all);
    const long = Number(r.lev_money_positions_long);
    const short = Number(r.lev_money_positions_short);
    const dLong = Number(r.change_in_lev_money_long);
    const dShort = Number(r.change_in_lev_money_short);
    if (!(oi > 0) || ![long, short, dLong, dShort].every(Number.isFinite) || !r.report_date_as_yyyy_mm_dd) continue;
    out.set(currency, {
      weekTo: r.report_date_as_yyyy_mm_dd.slice(0, 10),
      netChangePct: ((dLong - dShort) / oi) * 100,
      netPct: ((long - short) / oi) * 100,
    });
  }
  return out;
}

export async function fetchPositioning(now: number, stats?: RequestStats): Promise<Map<string, CurrencyPositioning>> {
  const codes = Object.values(FX_CURRENCIES).map(c => c.cftc).filter(Boolean).map(c => `'${c}'`).join(',');
  const since = new Date(now - 35 * 86_400_000).toISOString().slice(0, 10);
  const q = new URLSearchParams({
    $select: 'cftc_contract_market_code,report_date_as_yyyy_mm_dd,open_interest_all,lev_money_positions_long,lev_money_positions_short,change_in_lev_money_long,change_in_lev_money_short',
    $where: `cftc_contract_market_code in (${codes}) AND report_date_as_yyyy_mm_dd > '${since}'`,
    $order: 'report_date_as_yyyy_mm_dd DESC',
    $limit: '200',
  });
  return parseTff(await getJson<TffRow[]>(`${CFTC_TFF_URL}?${q}`, { stats, retries: 2, timeoutMs: 20_000 }));
}
