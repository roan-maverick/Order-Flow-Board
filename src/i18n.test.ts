import { describe, expect, it } from 'vitest';
import { demoCrypto, demoUs } from './data/demo';
import { fill, TABLES, wordsFor } from './i18n';
import { buildFlow, WINDOWS } from './model/flow';
import { boardText } from './model/report';

const NOW = Date.parse('2026-11-25T18:00:00Z');
const flows = [
  ...WINDOWS.crypto.map(w => buildFlow(demoCrypto(NOW), w.id)),
  ...WINDOWS.us.map(w => buildFlow(demoUs(NOW), w.id)),
];
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
const thai = /[฀-๿]/;

describe('check words', () => {
  it('the English templates rebuild exactly what the model wrote, so the Thai ones get the same values', () => {
    const en = wordsFor('en');
    for (const flow of flows) {
      for (const a of flow.assets) {
        for (const c of a.checks) {
          const vars = { ...c.say.vars, span: c.say.vars.window && TABLES.SPAN.en[c.say.vars.window], scope: c.say.vars.window && TABLES.SCOPE.en[c.say.vars.window], sector: a.sectorLabel };
          expect(fill(TABLES.CHECK_LABEL.en[c.say.label], vars)).toBe(c.label);
          expect(fill(TABLES.CHECK_NOTE.en[c.say.note], vars)).toBe(c.note);
          expect(en.checkLabel(c)).toBe(c.label);
        }
      }
    }
  });

  it('leaves no placeholder unfilled in Thai', () => {
    const th = wordsFor('th');
    for (const flow of flows) {
      for (const a of flow.assets) {
        for (const c of a.checks) {
          expect(th.checkLabel(c)).not.toMatch(/\{\w+\}/);
          expect(th.checkNote(c, a.sectorLabel)).not.toMatch(/\{\w+\}/);
        }
      }
    }
  });
});

describe('ui words', () => {
  it('uses the same placeholders in every language', () => {
    for (const key of Object.keys(TABLES.UI.en) as Array<keyof typeof TABLES.UI.en>) {
      expect(placeholders(TABLES.UI.th[key]), key).toEqual(placeholders(TABLES.UI.en[key]));
    }
    for (const table of [TABLES.CHECK_LABEL, TABLES.CHECK_NOTE]) {
      for (const key of Object.keys(table.en) as Array<keyof typeof table.en>) {
        expect(placeholders(table.th[key]), key).toEqual(placeholders(table.en[key]));
      }
    }
  });

  it('names every window, sector and build-up in Thai', () => {
    const th = wordsFor('th');
    for (const flow of flows) {
      expect(th.windowLabel(flow.window)).toMatch(/\d|รายวัน/);
      expect(th.windowScope(flow.window)).toMatch(thai);
      for (const s of flow.sectors) expect(th.sector(s.id, '')).not.toBe('');
      for (const a of flow.assets) expect(th.buildUp(a.buildUp)).not.toBe(a.buildUp.label);
    }
  });
});

describe('text brief', () => {
  it('stays English by default and can be written in Thai', () => {
    const flow = flows[0];
    const en = boardText(flow, { universe: 'Top 40' });
    expect(en).toContain('CRYPTO PERPETUALS');
    expect(en).not.toMatch(thai);
    const th = boardText(flow, { universe: 'ท็อป 40' }, 10, 'th');
    expect(th).toContain('ขาขึ้นที่แข็งแกร่งที่สุด');
    expect(th).toContain('ไม่ใช่คำแนะนำการลงทุน');
  });
});
