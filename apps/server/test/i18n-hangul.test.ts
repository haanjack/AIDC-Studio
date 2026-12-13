// UI i18n guard (I18N sweep B): no Hangul literal may remain in apps/web/src/**/*.{ts,tsx} outside i18n/locales.
// fix v2 2차 (QA): .ts files are scanned too — store toasts and format helpers showed Korean in the EN UI.
// User-visible Korean belongs in locales/ko/<ns>.ts behind t('<ns>.…') (docs/research/i18n-guide.md §5–6).
//
// Ignored: comments (// … and /* … */, including JSX {/* … */}), because they are never rendered.
// Allow-list (use sparingly, e.g. a language endonym such as '한국어' that is shown in its own script in every locale):
//   - a line containing `i18n-allow`             → that line is skipped
//   - a line containing `i18n-allow-next-line`   → the following line is skipped
//
// The comment stripper, the source walk and the allow-list live in i18n-scan.ts, shared with the other UI i18n guards.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hangulLines, sourcePath, walkSources, WEB_SRC } from './i18n-scan.ts';

describe('UI i18n: no hard-coded Hangul in .ts / .tsx', () => {
  it('the comment stripper and allow-list behave', () => {
    const sample = [
      "const a = '한글';",
      '// 주석\r', // CRLF working tree (Windows checkout): the stripper must still blank the comment
      "const b = 'x'; // 주석",
      '/* 블록',
      '   주석 */ const c = 1;',
      '{/* JSX 주석 */}',
      "const url = 'http://example.com'; const d = '값';",
      "const e = '한국어'; // i18n-allow: endonym",
      '// i18n-allow-next-line',
      "const f = '한국어';",
      '<input accept="image/*" /> <b>본문</b> {/* ok */}',
    ].join('\n');
    expect(hangulLines(sample).map((h) => h.line)).toEqual([1, 7, 11]);
  });

  it('every .ts / .tsx outside i18n/locales is free of Hangul literals', () => {
    const offenders: string[] = [];
    for (const file of walkSources()) {
      for (const h of hangulLines(readFileSync(file, 'utf8'))) offenders.push(`${sourcePath(WEB_SRC, file)}:${h.line}  ${h.text}`);
    }
    expect(offenders, `Move these strings to apps/web/src/i18n/locales/{en,ko}/<ns>.ts (or mark a deliberate exception with // i18n-allow)`).toEqual([]);
  });
});
