// The Playwright review scripts and the release smoke test run outside the unit suites, so two argument mistakes went unnoticed:
//  · page.waitForFunction(pageFunction, arg, options) — a few reviews passed the options as the second argument, so the intended
//    60 s / 45 s waits were the 30 s default and the page function received an object it never asked for;
//  · every fetch of the release smoke test ran without a timeout: a packaged server that accepts the connection and stalls held
//    each attempt for the client's default (300 s), and the CI job died on its own timeout with no diagnostic.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../tools/', import.meta.url));
const files = (dir: string) => readdirSync(join(ROOT, dir)).filter((name) => name.endsWith('.mjs')).map((name) => join(dir, name));

/** top-level arguments of every `name(` call in the source, with line numbers */
function calls(source: string, name: string): { line: number; args: string[] }[] {
  const out: { line: number; args: string[] }[] = [];
  const pattern = new RegExp(`\\b${name}\\(`, 'g');
  for (const match of source.matchAll(pattern)) {
    let depth = 1, start = match.index! + match[0].length, index = start, quote = '', escaped = false;
    const args: string[] = [];
    for (; index < source.length && depth > 0; index++) {
      const ch = source[index];
      if (quote) { if (escaped) escaped = false; else if (ch === '\\') escaped = true; else if (ch === quote) quote = ''; continue; }
      if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
      if (ch === '(' || ch === '{' || ch === '[') depth++;
      else if (ch === ')' || ch === '}' || ch === ']') { if (depth === 1) { args.push(source.slice(start, index).trim()); break; } depth--; }
      else if (ch === ',' && depth === 1) { args.push(source.slice(start, index).trim()); start = index + 1; }
    }
    out.push({ line: source.slice(0, match.index).split('\n').length, args });
  }
  return out;
}

describe('Playwright review scripts', () => {
  const reviews = files('quality').map((file) => ({ file, source: readFileSync(join(ROOT, file), 'utf8') }));

  it('waitForFunction takes its options third: the second argument is the value handed to the page function', () => {
    const offenders: string[] = [];
    // a page function may take an object of its own: only the option keys make the second argument an options object
    const isOptions = (text: string) => /^\{[\s\S]*\b(timeout|polling)\s*:/.test(text);
    for (const { file, source } of reviews) for (const { line, args } of calls(source, 'waitForFunction')) {
      if (args[1] && isOptions(args[1])) offenders.push(`${file}:${line} — options in the argument position`);
    }
    expect(offenders).toEqual([]);
    // … and the reviews that mean a longer wait really ask for one
    const waits = reviews.flatMap(({ file, source }) => calls(source, 'waitForFunction').map(({ line, args }) => ({ file, line, options: args[2] ?? '' })))
      .filter(({ options }) => /timeout/.test(options));
    expect(waits.length).toBeGreaterThan(8);
  });
});

describe('release smoke test', () => {
  const source = readFileSync(join(ROOT, 'release', 'smoke-release.mjs'), 'utf8');

  it('every request has a timeout of its own', () => {
    const without = calls(source, 'fetch').filter(({ args }) => !args.some((arg) => /\bsignal\s*:/.test(arg)));
    expect(without.map(({ line }) => `smoke-release.mjs:${line}`)).toEqual([]);
    // the timeouts are literals or the test's own constants
    const constants = Object.fromEntries([...source.matchAll(/^const (\w+) = ([\d_]+);/gm)].map((m) => [m[1], Number(m[2].replace(/_/g, ''))]));
    const timeoutOf = (text: string) => {
      const value = /AbortSignal\.timeout\((\w+)\)/.exec(text)?.[1];
      if (!value) return Number.NaN;
      return /^\d/.test(value) ? Number(value.replace(/_/g, '')) : constants[value] ?? Number.NaN;
    };
    // the readiness poll gives up on a stalled answer quickly, so a server that never answers is reported as such
    const lines = source.split('\n');
    const poll = calls(source, 'fetch').find(({ line }) => lines[line - 1].includes('ready ='));
    expect(poll).toBeDefined();
    expect(timeoutOf(poll!.args.join(' '))).toBeLessThanOrEqual(5000);
    // … while an ordinary request allows the server time to answer
    const others = calls(source, 'fetch').filter(({ line }) => !lines[line - 1].includes('ready ='));
    expect(others.length).toBeGreaterThan(5);
    for (const { args } of others) expect(timeoutOf(args.join(' ')), args.join(' ')).toBeGreaterThanOrEqual(10_000);
  });
});
