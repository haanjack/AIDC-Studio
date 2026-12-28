import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildServer } from '../src/app.ts';
import type { McpSettingsView, McpSnapshot } from '../src/mcpSnapshot.ts';

const snapshot: McpSnapshot = {
  project: {
    name: 'Demo', unsaved: true, analysisAt: '2026-10-05T00:00:00Z', halls: 2, racks: 3, gpus: 512, itMW: 1,
    facilityMW: 1.25, designPue: 1.25, errors: 0, warnings: 1, liquidHeatKW: 800, airHeatKW: 200, networkKW: 25, unconnectedLinks: 0,
  },
  hall: { name: 'Hall A', widthM: 16, depthM: 20, heightM: 4, raisedFloorM: 0.6, rackCount: 2, gpuCount: 256, budgetKW: 750 },
  equipment: ['R01', 'R02'].map((tag, i) => ({ tag, catalogId: 'mi355x', category: 'gpu-rack', rotationDeg: 0, xM: i, yM: 1 })),
  links: [{ fromRack: 'R01', toRack: 'R02', fabric: 'backend', count: 3, cableTypeId: 'optical', lengthM: 3, railCounts: [1, 2] }],
  fabrics: [], workloads: [], energy: null, hydraulics: null, thermal: null,
};
let dir: string, privateDir: string;
let app: FastifyInstance;
let client: Client;
async function start() {
  app = await buildServer({ dataDir: join(dir, 'projects'), webDist: join(dir, 'web'), seed: false, mcpPrivateDir: privateDir });
  await app.ready();
}
async function status(): Promise<McpSettingsView> {
  return (await app.inject({ url: '/api/mcp' })).json();
}
async function publish(persistent = false) {
  const response = await app.inject({ method: 'PUT', url: '/api/mcp', payload: {
    persistent, snapshot: { ...snapshot, project: { ...snapshot.project, apiKey: 'PRIVATE', notes: 'PRIVATE' } },
  } });
  expect(response.statusCode).toBe(200);
  return response.json<McpSettingsView>().share!;
}
const stop = (id: string) => app.inject({ method: 'DELETE', url: '/api/mcp/' + id });
const call = (name = 'aidc_design', args = {}) => client.callTool({ name, arguments: args });
async function connect(target = client, format: 'chatgpt' | 'claude' = 'chatgpt') {
  const view = await status();
  const toml = {
    command: JSON.parse(/^command = (.+)$/m.exec(view.chatgpt)![1]),
    args: JSON.parse(/^args = (.+)$/m.exec(view.chatgpt)![1]),
  };
  const json = JSON.parse(view.claude).mcpServers.aidc_studio;
  expect(json).toMatchObject(toml);
  const cfg = format === 'claude' ? json : toml;
  await target.connect(new StdioClientTransport(cfg));
  return cfg.args[1] as string;
}
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'aidc-mcp-'));
  privateDir = join(dir, 'private');
  client = new Client({ name: 'local-aidc-test', version: '1.0' });
  await start();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await client.close();
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

it('restricts share management to the same-origin loopback owner and validates the request', async () => {
  for (const opts of [
    { remoteAddress: '192.168.0.10' }, { headers: { host: 'studio.local' } },
    { headers: { origin: 'http://localhost:4321' } }, { headers: { 'x-forwarded-for': '127.0.0.1' } },
  ]) {
    for (const method of ['GET', 'PUT', 'DELETE'] as const) {
      const url = '/api/mcp' + (method === 'DELETE' ? '/saved' : '');
      const r = await app.inject({ method, url, ...opts });
      expect(r.statusCode).toBe(403);
    }
  }
  for (const payload of [{ snapshot, persistent: 'true' }, { snapshot, path: 'other' }, { snapshot: {} }]) {
    expect((await app.inject({ method: 'PUT', url: '/api/mcp', payload })).statusCode).toBe(400);
  }
  expect((await status()).share).toBeNull();
});

it('can read the last cable in a large hall without increasing the page size', async () => {
  const link = { ...snapshot.links[0], railCounts: Array(32).fill(1), count: 32 };
  const links = Array(85_000).fill(link);
  links.push({ ...link, toRack: 'Last rack' });
  const payload = JSON.stringify({ snapshot: { ...snapshot, links } });
  expect(Buffer.byteLength(payload)).toBeGreaterThan(12 * 1024 ** 2);
  const response = await app.inject({ method: 'PUT', url: '/api/mcp', headers: { 'content-type': 'application/json' }, payload });
  expect(response.statusCode).toBe(200);
  await connect();
  const page = await call('aidc_network', {
    snapshotId: response.json().share.id, view: 'links', offset: links.length - 1, limit: 1,
  });
  expect(page.structuredContent).toMatchObject({ total: links.length, nextOffset: null, rows: [{ toRack: 'Last rack' }] });
});

it('previews only the selected published SU, checks grouping and never writes to the share', async () => {
  await connect();
  const service = { catalogId: 'storage', perUnit: 1, shared: 1, total: 3 };
  const plan = {
    source: 'definition', count: 2, platformId: 'mi355x', racksPerUnit: 4, racks: 8,
    gpusPerRack: 64, plannedGpus: 512, storage: service, cpu: service, management: service,
    switchCatalogId: 'switch', topology: 'rail-optimized', cduCatalogId: 'cdu', cdusPerUnit: 'auto',
    rules: { rowsPerPod: 2, baseRacks: 4, splitAisles: false, hallCdu: 'auto' },
  };
  const helios = { ...plan, platformId: 'helios', racksPerUnit: 14, rules: { ...plan.rules, networkPodRacks: 14, splitAisles: true } };
  const r = await app.inject({ method: 'PUT', url: '/api/mcp', payload: {
    snapshot: { ...snapshot, hall: { ...snapshot.hall, scalableUnits: [plan, helios] } },
  } });
  const snapshotId = r.json().share.id;
  const preview = (args = {}) => call('aidc_preview_su_change', { snapshotId, setting: 'units', value: 4, ...args });
  expect((await preview()).structuredContent).toMatchObject({ status: 'select-unit' });
  expect((await preview({ unitIndex: 0 })).structuredContent).toMatchObject({
    status: 'preview', reviewCommand: 'Set 4 SUs', before: { plannedGpus: 512, storage: 3 }, after: { plannedGpus: 1024, storage: 5 },
    installedHallGpus: 256, applied: false, simulationRun: false,
  });
  expect((await preview({ unitIndex: 0, setting: 'storageShared', value: 0 })).structuredContent)
    .toMatchObject({ after: { storage: 2, plannedGpus: 512 } });
  expect((await preview({ unitIndex: 0, setting: 'computePerUnit', value: 8 })).structuredContent)
    .toMatchObject({ layoutPods: 4, after: { racks: 16, plannedGpus: 1024 } });
  for (const role of ['storage', 'management', 'cpu']) {
    for (const suffix of ['Shared', 'PerUnit']) {
      const result = await preview({ unitIndex: 0, setting: role + suffix, value: 2 });
      expect(result.structuredContent).toMatchObject({
        status: 'preview', before: { [role]: 3 }, after: { [role]: suffix === 'Shared' ? 4 : 5, plannedGpus: 512 },
        applied: false, simulationRun: false,
      });
    }
  }
  expect((await preview({ unitIndex: 0, value: 2 })).structuredContent).toMatchObject({ status: 'unchanged' });
  expect((await preview({ unitIndex: 2 })).structuredContent).toMatchObject({ status: 'no-such-unit' });
  expect((await preview({ unitIndex: 1, setting: 'computePerUnit', value: 1 })).structuredContent)
    .toMatchObject({ status: 'invalid', reason: 'su-helios-pod' });
  expect((await preview({ unitIndex: 1, value: 201 })).structuredContent).toMatchObject({ reason: 'su-layout-size' });
  expect((await preview({ unitIndex: 0, value: 401 })).structuredContent).toMatchObject({ reason: 'su-count' });
  expect((await preview({ unitIndex: 0, apply: true })).isError).toBe(true);
  expect((await preview({ unitIndex: 0, setting: '__proto__' })).isError).toBe(true);
  expect((await call()).structuredContent).toMatchObject({ hall: { scalableUnits: [plan, helios] } });
  await publish();
  expect((await preview({ unitIndex: 0 })).isError).toBe(true);
});

it('applies the same sharing and revocation rules to ChatGPT and Claude Desktop configurations', async () => {
  const other = new Client({ name: 'Claude Desktop', version: 'test' });
  try {
    await connect();
    await connect(other, 'claude');
    const readOther = () => other.callTool({ name: 'aidc_design', arguments: {} });
    expect((await readOther()).isError).toBe(true);
    const grant = await publish();
    for (const read of [call, readOther]) {
      expect((await read()).structuredContent).toMatchObject({ snapshotId: grant.id, projectName: 'Demo' });
    }
    await stop(grant.id);
    expect((await call()).isError).toBe(true);
    expect((await readOther()).isError).toBe(true);
  } finally {
    await other.close();
  }
});

it('runs all nine read-only tools on stdio, checks scope, pagination, expiry and revocation', async () => {
  const file = await connect();
  const tools = (await client.listTools()).tools;
  expect(tools).toHaveLength(9);
  expect(tools.every(tool => tool.annotations?.readOnlyHint && !tool.annotations.destructiveHint)).toBe(true);
  expect((await call()).isError).toBe(true);
  const grant = await publish();
  expect(grant.expiresAt! - grant.publishedAt).toBe(30 * 60 * 1000);
  expect(await readdir(privateDir)).toHaveLength(1);
  const locator = JSON.parse(await readFile(file, 'utf8'));
  expect(JSON.stringify(locator)).not.toContain('Demo');
  expect(JSON.stringify(await status())).not.toContain(locator.token);
  const url = 'http://127.0.0.1:' + locator.port + '/';
  expect((await fetch(url)).status).toBe(403);
  const auth = { authorization: 'Bearer ' + locator.token };
  expect((await fetch(url, { headers: { ...auth, origin: 'http://localhost' } })).status).toBe(403);
  const overview = await call();
  expect(overview.structuredContent).toMatchObject({ projectTotals: { gpus: 512 }, hall: { gpuCount: 256 }, snapshotId: grant.id });
  expect(JSON.stringify(overview)).not.toContain('PRIVATE');
  const params = { snapshotId: grant.id };
  expect((await call('aidc_equipment', { ...params, limit: 1 })).structuredContent)
    .toMatchObject({ total: 2, nextOffset: 1, rows: [{ tag: 'R01' }] });
  expect((await call('aidc_equipment', { ...params, limit: 51 })).isError).toBe(true);
  expect((await call('aidc_network', { ...params, view: 'links' })).structuredContent)
    .toMatchObject({ rows: [{ railCounts: [1, 2] }] });
  expect((await call('aidc_workloads', params)).structuredContent).toMatchObject({ total: 0 });
  for (const name of ['aidc_energy', 'aidc_thermal', 'aidc_hydraulics']) {
    const q = name === 'aidc_energy' ? params : { ...params, view: 'racks' };
    expect((await call(name, q)).structuredContent).toMatchObject({ available: false });
  }
  const clock = vi.spyOn(Date, 'now').mockReturnValue(grant.expiresAt!);
  expect((await fetch(url, { headers: auth })).status).toBe(403);
  clock.mockRestore();
  await stop(grant.id);
  expect((await call()).isError).toBe(true);
  expect(await readdir(privateDir)).toEqual([]);
});

it('restores only an explicit permanent copy with fresh credentials and removes it on stop', async () => {
  const file = await connect();
  const grant = await publish(true);
  expect(grant.expiresAt).toBeNull();
  const before = JSON.parse(await readFile(file, 'utf8'));
  await app.close();
  expect((await call()).isError).toBe(true);
  const files = await readdir(privateDir);
  expect(files).toHaveLength(1);
  const saved = join(privateDir, files[0]);
  const payload = await readFile(saved, 'utf8');
  expect(payload).not.toContain('PRIVATE');
  expect(payload).not.toContain(before.token);
  if (process.platform !== 'win32') expect((await stat(saved)).mode & 0o777).toBe(0o600);
  await start();
  expect((await status()).share).toEqual(grant);
  expect(JSON.parse(await readFile(file, 'utf8')).token).not.toEqual(before.token);
  expect((await call()).structuredContent).toMatchObject({ snapshotId: grant.id });
  await stop(grant.id);
  expect((await call()).isError).toBe(true);
  expect(await readdir(privateDir)).toEqual([]);
  await app.close();
  await start();
  expect((await status()).share).toBeNull();
});

it('rejects stale details and stale revocation, including when switching back to temporary sharing', async () => {
  await connect();
  const first = await publish(true);
  const next = await publish();
  await stop(first.id);
  expect((await call('aidc_equipment', { snapshotId: first.id })).isError).toBe(true);
  expect((await call()).structuredContent).toMatchObject({ snapshotId: next.id });
  await app.close();
  await start();
  expect((await status()).share).toBeNull();
  expect(await readdir(privateDir)).toEqual([]);
});

it('fails closed on damaged permanent data and lets the owner discard it', async () => {
  await publish(true);
  await app.close();
  await writeFile(join(privateDir, (await readdir(privateDir))[0]), '{}');
  await start();
  expect(await status()).toMatchObject({ share: null, restoreFailed: true });
  await stop('saved');
  expect(await readdir(privateDir)).toEqual([]);
});

it('previews the same scoped change via natural language and structured MCP input', async () => {
  await connect();
  const controls = [{ setting: 'itPowerBudgetKW', current: 950, scope: 'hall', min: 0 }];
  const r = await app.inject({ method: 'PUT', url: '/api/mcp', payload: { snapshot: { ...snapshot, controls } } });
  const snapshotId = r.json().share.id;
  const preview = async (args: object) => (await call('aidc_preview_setting', { snapshotId, ...args })).structuredContent;
  const result = await preview({ request: 'IT 전력 예산을 1.5MW로 설정해줘' });
  expect(result).toMatchObject({ status: 'preview', before: 950, after: 1500, applied: false, simulationRun: false });
  const both = { request: 'Set IT budget to 1.5 MW', setting: 'itPowerBudgetKW', value: 1500 };
  expect(await preview(both)).toEqual(result);
  expect(await preview({ ...both, value: 150 })).toMatchObject({ status: 'clarify' });
  expect(await preview({ setting: 'itPowerBudgetKW', value: 1500 })).toEqual(result);
  expect(await preview({ setting: 'itPowerBudgetKW', value: -10 })).toMatchObject({ status: 'invalid' });
  expect(await preview({ request: 'Set GPU to H100' })).toMatchObject({ status: 'unavailable' });
  expect(await preview({ request: 'Set power budget to 950 kW' })).toMatchObject({ status: 'unchanged' });
});
