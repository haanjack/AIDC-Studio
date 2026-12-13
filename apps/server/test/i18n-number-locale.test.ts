// UI i18n guard (numbers): a number is grouped as the interface language groups it, not as the browser is set.
// `x.toLocaleString()` without a locale uses the default locale of the browser — the one the visitor's operating system is
// set to. On a browser set to German, French or Swedish that groups thousands with a dot or a space ("6.912", "6 912"), while
// the rest of the interface groups with a comma (fmtInt, formatNumber: ko-KR / en-US). Measured when this guard was written:
// the GPU count of the top bar, the rack and GPU counts of the layout review, the IP map's address counts, the quantities of
// the diagrams and charts, the hall area of the Add hall menu — 25 calls in 11 files followed the browser locale, and the
// project list was collated in the locale of the browser.
//
// Every locale-sensitive call has to name its locale: toLocaleString / toLocaleDateString / toLocaleTimeString with a
// locale argument, and `new Intl.<Formatter>(locale, …)` with one. A line with `i18n-allow` is skipped.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allowed, sourcePath, stripComments, walkSources, WEB_SRC } from './i18n-scan.ts';

/** a call with no locale at all, or with `undefined` in its place */
const WITHOUT_LOCALE = /\.toLocale(?:String|DateString|TimeString)\(\s*\)|new Intl\.(?:NumberFormat|DateTimeFormat|RelativeTimeFormat|ListFormat|Collator|DisplayNames)\(\s*(?:undefined\s*)?[,)]/g;
const MENTIONED = /toLocale(?:String|DateString|TimeString)\(|new Intl\./;

/** every locale-sensitive call under `root` (the web sources by default) that lets the browser's locale decide */
export function localeBlindCalls(root: string = WEB_SRC): { file: string; line: number; text: string }[] {
  const hits: { file: string; line: number; text: string }[] = [];
  for (const file of walkSources(root)) {
    const raw = readFileSync(file, 'utf8').split('\n');
    stripComments(raw.join('\n')).split('\n').forEach((line, i) => {
      if (!MENTIONED.test(line) || allowed(raw, i)) return;
      for (const match of line.matchAll(WITHOUT_LOCALE)) hits.push({ file: sourcePath(root, file), line: i + 1, text: match[0] });
    });
  }
  return hits.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

describe('UI i18n: numbers and dates name the interface locale', () => {
  it('no call lets the locale of the browser decide', () => {
    expect(localeBlindCalls().map((h) => `${h.file}:${h.line} ${h.text}`)).toEqual([]);
  });

  it('finds the calls that let the browser decide, and only those', () => {
    const root = mkdtempSync(join(tmpdir(), 'aidc-i18n-numbers-'));
    try {
      mkdirSync(join(root, 'a'));
      writeFileSync(join(root, 'a', 'x.ts'), [
        'const a = (6.912).toLocaleString();',                                   // 1: no locale
        '// const commented = (7).toLocaleString()',                              // 2: a comment
        'const b = x.toLocaleString(intlTag(locale));',                           // 3: the interface locale
        'const c = new Intl.NumberFormat();',                                     // 4: no locale
        'const d = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });', // 5: undefined in its place
        'const e = new Intl.DateTimeFormat(tag, { dateStyle: "medium" });',       // 6: named
        'const f = y.toLocaleString(); // i18n-allow: a constant',                // 7: a deliberate exception
        'const g = z.toLocaleDateString();',                                      // 8: no locale
        'const h = new Intl.Collator(undefined, { numeric: true });',                // 9: undefined in its place
        'const i = new Intl.Collator(args.locale ?? \'en\', { numeric: true });',    // 10: named
      ].join('\n'));
      expect(localeBlindCalls(root).map((h) => `${sourcePath(root, join(root, 'a', 'x.ts'))}:${h.line} ${h.text}`)).toEqual([
        'a/x.ts:1 .toLocaleString()', 'a/x.ts:4 new Intl.NumberFormat()', 'a/x.ts:5 new Intl.NumberFormat(undefined,', 'a/x.ts:8 .toLocaleDateString()', 'a/x.ts:9 new Intl.Collator(undefined,',
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
