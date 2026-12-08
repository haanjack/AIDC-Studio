#!/usr/bin/env node
// Seed a server with many projects, to try the home screen (and the server) at scale.
//
//   npm run seed:projects -- [--count 3000] [--prefix "부하 테스트"]
//       Isolated trial (the default): starts a server on a temporary data folder, seeds it, prints the URL to open and
//       stops on Ctrl+C. The folder is removed afterwards (--keep keeps it). Real data is never touched.
//       The built web app is served when apps/web/dist exists (npm run build); otherwise the API alone is served.
//
//   npm run seed:projects -- --url http://127.0.0.1:8787 [--count 3000]
//       Seeds a server that is already running (for example `npm run server`). Writes to that server's data folder.
//
//   npm run seed:projects -- --url http://127.0.0.1:8787 --remove [--purge-trash]
//       Deletes the projects this tool seeded on that server (they go to the server trash; --purge-trash empties the
//       whole trash, including anything deleted by hand before).
//
// Other options: --port 9000, --data-dir <folder> (parent of the temporary folder; the system temp folder by default),
// --web-dist <folder>, --quiet.
// Only the empty site is seeded (about 8 KB per project), so thousands of projects take seconds and a few tens of MB.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : undefined; };

const count = Math.max(0, Number(value('--count') ?? 3000) || 0);
const prefix = (value('--prefix') ?? '부하 테스트').trim();
const quiet = flag('--quiet');
const SITES = ['사이트 A', '사이트 B', '사이트 C', '사이트 D', '사이트 E', '사이트 F'];
const pad = (n) => String(n).padStart(4, '0');
const projectName = (i) => `${prefix} ${pad(i)} · ${SITES[(i - 1) % SITES.length]}`;
const seededPattern = () => new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\d{4} · `);

const say = (...parts) => { console.log(...parts); };
/** Progress lines only; --quiet keeps the summary and drops these. */
const progress = (...parts) => { if (!quiet) console.log(...parts); };
const fail = (message) => { console.error(message); process.exit(1); };

async function api(url, path, init) {
  // The JSON content type goes only with a body: Fastify answers 400 to a bodiless request that claims JSON.
  const headers = { ...(init?.headers ?? {}), ...(init?.body !== undefined ? { 'content-type': 'application/json' } : {}) };
  const response = await fetch(url + path, { ...init, headers });
  let body = null;
  try { body = await response.json(); } catch { /* no body */ }
  return { status: response.status, body };
}

/** Creates projects 1..count over a few parallel requests; a name that already exists counts as done, so a rerun continues. */
async function seed(url, total) {
  const started = Date.now();
  let created = 0, existed = 0;
  const failures = [];
  const workers = Array.from({ length: Math.min(4, total) }, async (_, lane) => {
    for (let i = 1 + lane; i <= total; i += Math.min(4, total)) {
      const name = projectName(i);
      try {
        const { status, body } = await api(url, '/api/projects', { method: 'POST', body: JSON.stringify({ template: 'empty', name }) });
        if (status === 201) created++;
        else if (status === 409) existed++;
        else failures.push(`${name}: ${status} ${body?.code ?? ''} ${body?.error ?? ''}`.trim());
      } catch (error) { failures.push(`${name}: ${error.message}`); }
      const done = created + existed + failures.length;
      if (done % 500 === 0 || done === total) progress(`  ${done} / ${total}`);
      if (failures.length >= 5 && created + existed === 0) return; // the server is not accepting projects: stop early
    }
  });
  await Promise.all(workers);
  return { created, existed, failures, elapsedMs: Date.now() - started };
}

async function measure(url) {
  const t0 = Date.now();
  const { status, body } = await api(url, '/api/projects');
  const listMs = Date.now() - t0;
  return { listMs, status, projectsOnServer: Array.isArray(body) ? body.length : null };
}

async function folderBytes(dir) {
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const path = join(dir, entry.name);
    total += entry.isDirectory() ? await folderBytes(path) : (await stat(path).catch(() => ({ size: 0 }))).size;
  }
  return total;
}

const recordFile = (url) => join(tmpdir(), `aidc-studio-seed-${createHash('sha1').update(url).digest('hex').slice(0, 12)}.json`);
async function recordSeeded(url, total) {
  // Names are the record: --remove finds them on the server, so the file only tells a later run what was put where.
  const file = recordFile(url);
  const previous = existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : { runs: [] };
  await writeFile(file, JSON.stringify({ url, prefix, runs: [...previous.runs, { count: total, at: new Date().toISOString() }] }, null, 1));
}

async function removeSeeded(url, purgeTrash) {
  const { status, body } = await api(url, '/api/projects');
  if (status !== 200 || !Array.isArray(body)) fail(`Could not list ${url}/api/projects (HTTP ${status}).`);
  const pattern = seededPattern();
  const targets = body.filter((p) => pattern.test(p.name ?? ''));
  say(`Deleting ${targets.length} project(s) named "${prefix} NNNN · …" on ${url}`);
  let deleted = 0, lastKept = 0;
  const failed = [];
  for (const p of targets) {
    const r = await api(url, `/api/projects/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
    if (r.status === 200) deleted++;
    else if (r.status === 400 && r.body?.code === 'last-project') lastKept++;
    else failed.push(`${p.name}: ${r.status} ${r.body?.code ?? ''}`);
    if (deleted && deleted % 500 === 0) progress(`  ${deleted} / ${targets.length}`);
  }
  say(`Deleted ${deleted}${lastKept ? `, kept ${lastKept} (the server never deletes its last remaining project)` : ''}${failed.length ? `, failed ${failed.length}` : ''}. They are in the server trash until it is purged.`);
  for (const f of failed.slice(0, 5)) say(`  ${f}`);
  if (purgeTrash) {
    const r = await api(url, '/api/projects/trash', { method: 'DELETE' });
    say(`Trash purged (HTTP ${r.status}): ${r.body?.removed ?? r.body?.entries?.length ?? '?'} entr${(r.body?.removed ?? r.body?.entries?.length ?? 0) === 1 ? 'y' : 'ies'} removed.`);
  } else {
    say('Trash keeps them for now. Empty it in the app (최근 삭제…), or rerun with --purge-trash to empty the whole trash.');
  }
}

async function main() {
  const target = value('--url');
  if (target) {
    const url = target.replace(/\/$/, '');
    const health = await api(url, '/api/health').catch((error) => ({ status: 0, body: { error: error.message } }));
    if (health.status !== 200) fail(`No AIDC Studio server answered at ${url} (${health.body?.error ?? 'HTTP ' + health.status}). Start it with npm run server, or omit --url for an isolated trial.`);
    if (flag('--remove')) return removeSeeded(url, flag('--purge-trash'));
    if (!count) fail('--count must be greater than 0.');
    say(`Seeding ${count} projects on ${url} (this writes to that server's data folder; --remove deletes them again).`);
    const result = await seed(url, count);
    await recordSeeded(url, count);
    const m = await measure(url);
    say(`Created ${result.created}, already present ${result.existed}, failed ${result.failures.length}, in ${(result.elapsedMs / 1000).toFixed(1)} s.`);
    for (const f of result.failures.slice(0, 5)) say(`  ${f}`);
    say(`GET /api/projects: ${m.projectsOnServer} projects in ${m.listMs} ms.`);
    return;
  }

  // Isolated trial: own server, own folder (a new subfolder of --data-dir or the system temp folder), removed on exit.
  const { buildServer } = await import(join(REPO, 'apps/server/src/app.ts'));
  const base = join(value('--data-dir') ? resolve(value('--data-dir')) : tmpdir(), `aidc-studio-seed-${process.pid}-${Date.now().toString(36)}`);
  await mkdir(base, { recursive: true });
  const webDist = value('--web-dist') ? resolve(value('--web-dist')) : join(REPO, 'apps/web/dist');
  const publicAssets = join(REPO, 'apps/web/public/assets');
  const hasWeb = existsSync(join(webDist, 'index.html'));
  const app = await buildServer({
    dataDir: join(base, 'projects'), catalogDir: join(base, 'catalog'), trashDir: join(base, 'trash'),
    dataDirOverrideFile: join(base, 'settings/data-dir.json'), seed: false, logger: false, webDist, publicAssets,
  });
  const url = await app.listen({ host: '127.0.0.1', port: Number(value('--port') ?? 0) });
  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    say('\nStopping…');
    await app.close().catch(() => {});
    if (flag('--keep')) say(`Data kept in ${base}`);
    else { await rm(base, { recursive: true, force: true }); say(`Removed ${base}`); }
    process.exit(0);
  };
  process.on('SIGINT', () => { void close(); });
  process.on('SIGTERM', () => { void close(); });
  say(`Isolated server (temporary data folder, nothing else is touched):\n  ${url}\n  data: ${base}`);
  if (!hasWeb) say('  No web build found: serving the API only. Run "npm run build" first to get the home screen, or pass --web-dist.');
  if (count) {
    say(`Seeding ${count} projects…`);
    const result = await seed(url, count);
    const m = await measure(url);
    const mb = ((await folderBytes(join(base, 'projects'))) / 1_048_576).toFixed(1);
    say(`Created ${result.created}, already present ${result.existed}, failed ${result.failures.length}, in ${(result.elapsedMs / 1000).toFixed(1)} s (${(result.elapsedMs / Math.max(1, result.created + result.existed)).toFixed(1)} ms per project).`);
    for (const f of result.failures.slice(0, 5)) say(`  ${f}`);
    say(`GET /api/projects: ${m.projectsOnServer} projects in ${m.listMs} ms. Projects folder: ${mb} MB.`);
  }
  say('Open the URL above. Ctrl+C stops the server.');
  await new Promise(() => {});
}

main().catch((error) => fail(String(error?.message ?? error)));
