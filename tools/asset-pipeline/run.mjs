#!/usr/bin/env node
/** Cross-platform Python launcher for the asset pipeline (npm run assets -- [args]).
 *
 * Prefers the pipeline venv (tools/asset-pipeline/.venv: Scripts/python.exe on Windows, bin/python elsewhere),
 * then falls back to python3 / python / py -3 — the interpreter names differ per OS. Usage:
 *   node run.mjs build_all.py [--skip-thumbs ...]   (script path relative to this file, args forwarded as-is)
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';

const here = resolve(import.meta.dirname);
const [script, ...args] = process.argv.slice(2);
if (!script) {
  console.error('usage: node run.mjs <script.py> [args...]');
  process.exit(2);
}

const venvDir = join(here, '.venv');
const isWin = process.platform === 'win32';
const venvPythons = isWin
  ? [join(venvDir, 'Scripts', 'python.exe')]
  : [join(venvDir, 'bin', 'python'), join(venvDir, 'bin', 'python3')];
const candidates = [
  ...venvPythons.filter((p) => existsSync(p)),
  ...(!isWin ? ['python3', 'python'] : []),
  ...(isWin ? ['python', 'py'] : []),
].map((cmd) => (isWin && cmd === 'py' ? { cmd, pre: ['-3'] } : { cmd, pre: [] }));

for (const { cmd, pre } of candidates) {
  const r = spawnSync(cmd, [...pre, join(here, script), ...args], { stdio: 'inherit', env: { ...process.env, PYTHONUTF8: '1' } });
  if (r.error) continue; // interpreter not found → try the next candidate
  process.exit(r.status ?? 1);
}
console.error(`no python interpreter found (tried: ${candidates.map((c) => c.cmd).join(', ')}) — install Python 3.10+ or create tools/asset-pipeline/.venv`);
process.exit(127);
