import { useEffect, useRef } from 'react';
import type { Flow, FlowAsset } from '../model/flow';
import { Candles } from './Candles';
import { compact, compactUsd, price, signedPct, signedPrice } from './format';
import { useText } from './useText';

interface Props {
  flow: Flow;
  asset: FlowAsset;
  onClose: () => void;
  timeZone?: string;
}

export function Detail({ flow, asset: a, onClose, timeZone }: Props) {
  const tx = useText();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const sc = a.side === 'bullish' ? 'bull' : a.side === 'bearish' ? 'bear' : 'flat';
  const isCrypto = flow.market === 'crypto';
  const levelKind = a.support?.kind ?? a.resistance?.kind;
  const sector = tx.sector(a.sector, a.sectorLabel);
  const scope = tx.windowScope(flow.window);
  const source = `${tx.phrase(flow.source)}${flow.note ? ` · ${tx.phrase(flow.note)}` : ''}`;

  return (
    <div className="overlay" onClick={onClose}>
      <div className={`detail side-${sc}`} role="dialog" aria-label={tx.t('detail.label', { symbol: a.symbol })} tabIndex={-1} ref={ref} onClick={e => e.stopPropagation()}>
        <header>
          <div className="id">
            <h2>{a.symbol}</h2>
            <span className="nm">{a.name} · {sector}</span>
          </div>
          <div className="quote">
            <span className="pct">{signedPct(a.changePct)}</span>
            <span className="px">{price(a.price)} <em>{signedPrice(a.price - a.base)}</em></span>
          </div>
          <span className={`badge ${sc}`}>{tx.side(a.side)}</span>
          <button className="close" onClick={onClose} aria-label={tx.t('detail.close')}>×</button>
        </header>

        <p className="lede">
          {a.side === 'rangebound'
            ? tx.t('detail.ledeFlat', { floor: flow.window.floor, scope })
            : tx.rich('detail.lede', {
                buildUp: tx.buildUp(a.buildUp),
                scope,
                rank: a.rank,
                count: a.side === 'bullish' ? flow.bullish.length : flow.bearish.length,
                side: tx.side(a.side, true),
                held: a.checksHeld,
                counted: a.checksCounted,
              })}
        </p>

        <div className="chartbox">
          <Candles candles={a.candles} width={700} height={250} max={96} support={a.support} resistance={a.resistance} zone={a.zone} detailed timeZone={timeZone} />
          <div className="legend">
            <span><i className="sw sup" />{tx.t('level.support')} {levelKind === 'options' ? tx.t('level.putWall') : levelKind === 'volume' ? tx.t('level.volumeShelf') : ''}</span>
            <span><i className="sw res" />{tx.t('level.resistance')} {levelKind === 'options' ? tx.t('level.callWall') : levelKind === 'volume' ? tx.t('level.volumeShelf') : ''}</span>
            {a.zone && <span><i className="sw zone" />{tx.t(isCrypto ? 'detail.zoneCrypto' : 'detail.zoneUs')}</span>}
          </div>
        </div>

        <div className="cols">
          <section>
            <h3>{tx.t('detail.why')}</h3>
            <ul className="checks">
              {a.checks.map(c => (
                <li key={c.id} className={c.pass == null ? 'na' : c.pass ? 'ok' : 'no'}>
                  <i>{c.pass == null ? '–' : c.pass ? '✓' : '✕'}</i>
                  <div><b>{tx.checkLabel(c)}</b><span>{tx.checkNote(c, flow.sectors.find(s => s.id === c.say.vars.sector)?.label)}</span></div>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3>{tx.t('detail.readings')}</h3>
            <dl className="stats">
              <dt>{tx.t('detail.buildUp')}</dt><dd>{tx.buildUp(a.buildUp)}</dd>
              {isCrypto ? <>
                <dt>{tx.t('detail.oi')}</dt><dd>{compactUsd(a.oiValue)} <em>{signedPct(a.oiChangePct)}</em></dd>
                <dt>{tx.t('detail.funding')}</dt><dd>{a.funding == null ? '—' : `${(a.funding * 100).toFixed(4)}%`}</dd>
                <dt>{tx.t('detail.taker')}</dt><dd>{a.takerBuyShare == null ? '—' : tx.t('detail.ofVolume', { pct: (a.takerBuyShare * 100).toFixed(1) })}</dd>
              </> : <>
                <dt>{tx.t('detail.rvol')}</dt><dd>{a.rvol == null ? '—' : `${a.rvol.toFixed(2)}×`}</dd>
                <dt>{tx.t('detail.callPut')}</dt><dd>{a.callPutRatio == null ? '—' : a.callPutRatio.toFixed(2)}</dd>
                <dt>{tx.t('detail.volume')}</dt><dd>{compact(a.candles.reduce((s, c) => s + c.v, 0))}</dd>
              </>}
              <dt>{tx.t('level.support')}</dt><dd>{a.support ? <>{price(a.support.price)} <em>{signedPct(a.support.distancePct)}</em></> : '—'}</dd>
              <dt>{tx.t('level.resistance')}</dt><dd>{a.resistance ? <>{price(a.resistance.price)} <em>{signedPct(a.resistance.distancePct)}</em></> : '—'}</dd>
              <dt>{tx.t('level.zone')}</dt><dd>{a.zone ? `${price(a.zone.low)} – ${price(a.zone.high)}` : '—'}</dd>
              <dt>{tx.t('detail.sector')}</dt><dd>{sector}</dd>
            </dl>
          </section>
        </div>
        <footer>{tx.t('detail.foot', { source })}</footer>
      </div>
    </div>
  );
}
