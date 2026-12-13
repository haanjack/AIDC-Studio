// Shared by the UI i18n guards (i18n-hangul, i18n-number-locale): walk the web sources and read them without their comments.
import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export const WEB_SRC = join(import.meta.dirname, '../../web/src');
const LOCALES = join(WEB_SRC, 'i18n/locales');

/** every .ts / .tsx under `root` (the web sources by default), outside the dictionaries and node_modules */
export function walkSources(root: string = WEB_SRC, out: string[] = []): string[] {
  for (const name of readdirSync(root)) {
    const p = join(root, name);
    if (statSync(p).isDirectory()) {
      if (p === LOCALES || name === 'node_modules') continue;
      walkSources(p, out);
    } else if ((name.endsWith('.tsx') || name.endsWith('.ts')) && !name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

/** the path of `file` under `root`, with forward slashes (the same on a Windows checkout) */
export const sourcePath = (root: string, file: string) => relative(root, file).split(sep).join('/');

/**
 * Blank out comments while keeping line numbers. Heuristic, not a parser: `/*` only opens a comment at the start of a
 * line or after whitespace / `{ ( , ;` (so `accept="image/*"` is not a comment), and `//` only after start or whitespace
 * (so `'http://…'` is not a comment).
 */
export function stripComments(src: string): string {
  const blanked = src.replace(/(^|[\s{(,;])\/\*[\s\S]*?\*\//g, (m, lead: string) => lead + m.slice(lead.length).replace(/[^\n]/g, ' '));
  return blanked
    .split('\n')
    // [^\n]* instead of .* : JS `.` does not match \r, so a CRLF working tree (Windows checkout) would leave the comment unstripped
    .map((line) => line.replace(/(^|\s)\/\/[^\n]*$/, '$1'))
    .join('\n');
}

export const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힣]/;

/** the lines of `src` that hold Hangul outside comments and outside the allow-list (a line with `i18n-allow`, or the line after `i18n-allow-next-line`) */
export function hangulLines(src: string): { line: number; text: string }[] {
  const raw = src.split('\n');
  const code = stripComments(src).split('\n');
  const hits: { line: number; text: string }[] = [];
  code.forEach((line, i) => {
    if (!HANGUL.test(line)) return;
    if (raw[i].includes('i18n-allow') || (i > 0 && raw[i - 1].includes('i18n-allow-next-line'))) return;
    hits.push({ line: i + 1, text: raw[i].trim().slice(0, 120) });
  });
  return hits;
}

/** true when the line, or the one before it, carries the `i18n-allow` mark (a deliberate exception) */
export function allowed(raw: string[], index: number): boolean {
  return raw[index].includes('i18n-allow') || (index > 0 && raw[index - 1].includes('i18n-allow-next-line'));
}
