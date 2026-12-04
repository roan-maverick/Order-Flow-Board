import type { Flow, FlowAsset } from '../model/flow';
import { price, signedPct } from './format';

/**
 * Headline prices above the board (commodities): each symbol given that is on the board,
 * in that order, with its price and its move over the window. The board itself shows prices
 * only on the bullish and bearish cards, so a quiet gold would otherwise show no price at all.
 * A click opens the full reading.
 */
export function Quotes({ flow, symbols, onPick }: { flow: Flow; symbols: string[]; onPick: (symbol: string) => void }) {
  const bySymbol = new Map(flow.assets.map(a => [a.symbol, a]));
  const shown = symbols.map(s => bySymbol.get(s)).filter((a): a is FlowAsset => a != null);
  if (!shown.length) return null;
  return (
    // Two even rows on a wide screen (one row for five or fewer); one scrolling row on a phone.
    <div className="quotes" aria-label="Prices" style={{ ['--cols' as string]: shown.length > 5 ? Math.ceil(shown.length / 2) : shown.length }}>
      {shown.map(a => (
        <button key={a.symbol} className="quote" onClick={() => onPick(a.symbol)} title={`${a.name}: ${price(a.price, a.decimals)}, ${signedPct(a.changePct)} ${flow.window.scope}`}>
          <b>{a.symbol}</b>
          <span className="px">{price(a.price, a.decimals)}</span>
          <span className={`ch${a.changePct > 0 ? ' up' : a.changePct < 0 ? ' down' : ''}`}>{signedPct(a.changePct)}</span>
        </button>
      ))}
    </div>
  );
}
