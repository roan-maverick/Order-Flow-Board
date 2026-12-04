import { COMMODITIES } from '../../src/data/commodities';
import type { ManagedMoney } from '../../src/data/types';
import { getJson, type RequestStats } from '../http';

/**
 * Managed money's positioning in each commodity future, from the CFTC's weekly Disaggregated
 * Commitments of Traders report, futures only (its public open-data API; no key needed).
 * "Managed money" is hedge funds, CTAs and commodity pools: the speculative money, as opposed to
 * producers, merchants and swap dealers. Positions are as of Tuesday and published on Friday,
 * so this is last week's slow money, not today's flow.
 */
export const CFTC_DISAGG_URL = 'https://publicreporting.cftc.gov/resource/72hh-3qpy.json';

interface DisaggRow {
  cftc_contract_market_code?: string;
  report_date_as_yyyy_mm_dd?: string;
  open_interest_all?: string;
  m_money_positions_long_all?: string;
  m_money_positions_short_all?: string;
  change_in_m_money_long_all?: string;
  change_in_m_money_short_all?: string;
}

/** The latest report per commodity, by board symbol. Rows come newest first. */
export function parseDisaggregated(rows: DisaggRow[]): Map<string, ManagedMoney> {
  const byCode = new Map(COMMODITIES.filter(c => c.cftc).map(c => [c.cftc!, c.symbol]));
  const out = new Map<string, ManagedMoney>();
  for (const r of rows) {
    const symbol = byCode.get(r.cftc_contract_market_code ?? '');
    if (!symbol || out.has(symbol)) continue;
    const oi = Number(r.open_interest_all);
    const long = Number(r.m_money_positions_long_all);
    const short = Number(r.m_money_positions_short_all);
    const dLong = Number(r.change_in_m_money_long_all);
    const dShort = Number(r.change_in_m_money_short_all);
    if (!(oi > 0) || ![long, short, dLong, dShort].every(Number.isFinite) || !r.report_date_as_yyyy_mm_dd) continue;
    out.set(symbol, {
      weekTo: r.report_date_as_yyyy_mm_dd.slice(0, 10),
      netChangePct: ((dLong - dShort) / oi) * 100,
      netPct: ((long - short) / oi) * 100,
    });
  }
  return out;
}

export async function fetchManagedMoney(now: number, stats?: RequestStats): Promise<Map<string, ManagedMoney>> {
  const codes = COMMODITIES.map(c => c.cftc).filter(Boolean).map(c => `'${c}'`).join(',');
  const since = new Date(now - 35 * 86_400_000).toISOString().slice(0, 10);
  const q = new URLSearchParams({
    $select: 'cftc_contract_market_code,report_date_as_yyyy_mm_dd,open_interest_all,m_money_positions_long_all,m_money_positions_short_all,change_in_m_money_long_all,change_in_m_money_short_all',
    $where: `cftc_contract_market_code in (${codes}) AND report_date_as_yyyy_mm_dd > '${since}'`,
    $order: 'report_date_as_yyyy_mm_dd DESC',
    $limit: '300',
  });
  return parseDisaggregated(await getJson<DisaggRow[]>(`${CFTC_DISAGG_URL}?${q}`, { stats, retries: 2, timeoutMs: 20_000 }));
}
