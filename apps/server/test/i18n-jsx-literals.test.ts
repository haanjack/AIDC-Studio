// UI i18n guard (text): what a component shows as text, and the names it gives to the screen reader, come from the dictionaries.
// The guard next to this file (i18n-hangul) keeps Korean out of the components; nothing kept English in. Measured when this
// guard was written, the Korean interface still showed "Open Rack specifications", "liquid-cooling interfaces" (the links under
// the architecture baseline), "link" in the catalog evidence table, and named two views for the screen reader in English only.
//
// The TypeScript parser reads every JSX text node, and the string literal of title / aria-label / alt / placeholder. A text is
// English prose when it holds a lower-case word of three letters or more ("link", "goodput", "Open Rack specifications");
// acronyms, units, symbols and product names are left alone. Allow-list (as in the Hangul guard): a line containing
// `i18n-allow` is skipped. The QA-only viewer harness and asset lab are not user interface and are not read.
import ts from 'typescript';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB_SRC = resolve(import.meta.dirname, '../../web/src');
const LOCALES = join(WEB_SRC, 'i18n/locales');
/** development-only pages: the viewer test harness and the asset review lab */
const NOT_INTERFACE = new Set(['viewer/harness.tsx', 'viewer/AssetLab.tsx']);
const NAMED_ATTRIBUTES = new Set(['title', 'aria-label', 'alt', 'placeholder']);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (p === LOCALES || name === 'node_modules') continue;
      walk(p, out);
    } else if (name.endsWith('.tsx') && !name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

/** units and symbols that are words of three letters or more: the same in every language */
const UNITS = new Set(('kva mva kwh mwh gbps mbps tbps kbps mib gib tib mah rpm cfm psi bar fps iops tops lpm gpm tok min m2 m3 max avg std p50 p90 p95 p99 ' +
  'pflops tflops gflops mlups tlps').split(' '));
/** the product name, spelled as it is in every language */
const NAMES = new Set(['AIDC Studio', 'AIDC STUDIO']);
/** technical terms that are the same in every language (their lower-case letter would otherwise read as prose) */
const TERMS = new Set(['IPv4', 'IPv6', 'MoE']);

/**
 * An English phrase: a word of three letters or more that has a lower-case letter ("link", "Goodput", "Open Rack
 * specifications"). Acronyms (GPU, CDU, TTFT SLO), units and symbols (kW, kVA, tok/s, min), and the product name are not.
 */
export function isEnglishProse(text: string): boolean {
  if (NAMES.has(text.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, ''))) return false;
  for (const token of text.split(/[\s,.·•|/;:()\[\]{}<>+=~^%×°–—…-]+/)) {
    if (token.length < 3 || !/[a-z]/.test(token) || UNITS.has(token.toLowerCase()) || TERMS.has(token)) continue;
    return true;
  }
  return false;
}

/** The JSX text nodes and the named attribute literals of a component, with their line numbers. */
export function literalTexts(source: string, fileName: string): { line: number; text: string; kind: 'text' | string }[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: { line: number; text: string; kind: 'text' | string }[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) {
      // JSX whitespace: line breaks with their indentation are not text
      const text = node.getText(file).replace(/\s*\n\s*/g, ' ').trim();
      if (text) out.push({ line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, text, kind: 'text' });
    } else if (ts.isJsxAttribute(node) && NAMED_ATTRIBUTES.has(node.name.getText(file)) && node.initializer && ts.isStringLiteral(node.initializer)) {
      out.push({ line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, text: node.initializer.text, kind: node.name.getText(file) });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return out;
}

/** every English phrase a component shows as text or hands to the screen reader */
export function englishLiterals(root: string = WEB_SRC): { file: string; line: number; text: string; kind: string }[] {
  const hits: { file: string; line: number; text: string; kind: string }[] = [];
  for (const path of walk(root)) {
    const rel = relative(root, path).split(sep).join('/');
    if (NOT_INTERFACE.has(rel)) continue;
    const source = readFileSync(path, 'utf8');
    const lines = source.split('\n');
    for (const { line, text, kind } of literalTexts(source, path)) {
      if (!isEnglishProse(text)) continue;
      // a web address is the same in every language; `i18n-allow` marks a deliberate exception on that line
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) || (lines[line - 1] ?? '').includes('i18n-allow')) continue;
      hits.push({ file: rel, line, text, kind });
    }
  }
  return hits.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

describe('UI i18n: no English text literal in components', () => {
  it('every JSX text and every accessible name comes from the dictionaries', () => {
    const hits = englishLiterals();
    expect(hits.map((h) => `${h.file}:${h.line} [${h.kind}] "${h.text.slice(0, 70)}"`)).toEqual([]);
  });

  it('tells an English phrase from an acronym, a unit, a symbol and a name', () => {
    // prose, lower-case or capitalised — what the interface showed in English only
    for (const text of ['link', 'Link', 'goodput', 'Open Rack specifications', 'liquid-cooling interfaces', '3D cooling layout', 'IP map path', 'Add', 'Details']) {
      expect(isEnglishProse(text), text).toBe(true);
    }
    // acronyms, units, symbols, the product name and technical terms are the same in every language
    for (const text of ['GPU', 'CDU', 'TTFT SLO', 'RCI HI / LO', 'BOM CSV', 'kW', 'kVA', 'm³', 'tok/s', 'tok/s ·', 'min', 'max', 'AIDC Studio', 'AIDC Studio:', '· AIDC Studio', '← AIDC Studio', 'IPv4', 'IPv6 /48', 'MoE', '3D', '100% 3D', '×', 'N+1', 'p95']) {
      expect(isEnglishProse(text), text).toBe(false);
    }
  });

  it('reads JSX text and named attributes, and nothing else', () => {
    const source = [
      '<div title="Full power report" aria-label={t("a")}>',
      '  <p>Open Rack specifications</p>',
      '  <span>GPU</span><span>kW</span><a href="https://x.test">x.test</a>',
      '  <a href="#a" title="i18n-allow Details">Details</a>',
      '  {items.length > 2 && "shown) &&"}',
      '</div>',
    ].join('\n');
    expect(literalTexts(source, 'x.tsx').map((x) => [x.kind, x.text])).toEqual([
      ['title', 'Full power report'], ['text', 'Open Rack specifications'], ['text', 'GPU'], ['text', 'kW'], ['text', 'x.test'],
      ['title', 'i18n-allow Details'], ['text', 'Details'],
    ]);
  });
});
