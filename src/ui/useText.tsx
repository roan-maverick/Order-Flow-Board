import { createContext, Fragment, useContext, type ReactNode } from 'react';
import { wordsFor, type Lang, type UiKey, type Words } from '../i18n';

export const LangContext = createContext<Lang>('en');

/**
 * A template with <b>…</b> and <code>…</code> tags and {name} placeholders,
 * as React nodes. Placeholders may be elements (a link, say).
 */
export function rich(template: string, vars: Record<string, ReactNode> = {}): ReactNode {
  const parts: ReactNode[] = [];
  const re = /<(b|code)>(.*?)<\/\1>|\{(\w+)\}/g;
  let last = 0;
  let k = 0;
  for (let m = re.exec(template); m; m = re.exec(template)) {
    if (m.index > last) parts.push(template.slice(last, m.index));
    if (m[1] === 'b') parts.push(<b key={k++}>{rich(m[2], vars)}</b>);
    else if (m[1] === 'code') parts.push(<code key={k++}>{m[2]}</code>);
    else parts.push(<Fragment key={k++}>{vars[m[3]] ?? m[0]}</Fragment>);
    last = re.lastIndex;
  }
  if (last < template.length) parts.push(template.slice(last));
  return <>{parts}</>;
}

export type Text = Words & { rich: (key: UiKey, vars?: Record<string, ReactNode>) => ReactNode };

const make = (lang: Lang): Text => {
  const w = wordsFor(lang);
  return { ...w, rich: (key, vars) => rich(w.raw(key), vars) };
};
const TEXT: Record<Lang, Text> = { en: make('en'), th: make('th') };

/** The board's words in the language picked in the top bar. */
export const useText = (): Text => TEXT[useContext(LangContext)];
