// The model API key travels in an HTTP header and in error messages back to the caller. A key with a line break or NUL in it
// cannot be sent — fetch refuses the header with a message that quotes the whole value — and that message used to reach
// /api/llm/status, /api/llm/test and the chat stream verbatim: the key, echoed to whoever can call the API. Such a value can
// only come from the environment or from the settings file (the web input is a single line), so both are held to one line.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildServer } from '../src/app.ts';
import { LlmSettings, llmConfigFromEnv } from '../src/llmSettings.ts';

let mock: Server;
let mockUrl = '';
let dir: string;
let app: FastifyInstance;
const saved = { LLM_BASE_URL: process.env.LLM_BASE_URL, LLM_API_KEY: process.env.LLM_API_KEY, LLM_MODEL: process.env.LLM_MODEL };

beforeAll(async () => {
  mock = createServer((req, res) => {
    if (req.method === 'GET' && req.url?.endsWith('/v1/models')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-model', object: 'model' }] }));
      return;
    }
    res.writeHead(500).end();
  });
  await new Promise<void>((resolve) => mock.listen(0, '127.0.0.1', resolve));
  mockUrl = `http://127.0.0.1:${(mock.address() as AddressInfo).port}`;
});
afterAll(async () => { await new Promise<void>((resolve) => mock.close(() => resolve())); });
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'aidc-llm-key-'));
  for (const key of ['LLM_BASE_URL', 'LLM_API_KEY', 'LLM_MODEL'] as const) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});
afterEach(async () => { if (app) await app.close(); app = undefined!; await rm(dir, { recursive: true, force: true }); });

const start = () => buildServer({ dataDir: join(dir, 'projects'), webDist: join(dir, 'no-dist'), seed: false, logger: false });
const settingsFile = async (content: Record<string, unknown>) => {
  await mkdir(join(dir, 'settings'), { recursive: true });
  await writeFile(join(dir, 'settings', 'llm.json'), JSON.stringify(content), { mode: 0o600 });
};

describe('API key and model id are one line', () => {
  it('the environment: a value with a line break, tab or NUL is not taken; a padded one is trimmed', () => {
    expect(llmConfigFromEnv({ LLM_BASE_URL: `${mockUrl}/v1`, LLM_API_KEY: 'sk-live\nSECOND-LINE' }).apiKey).toBeUndefined();
    expect(llmConfigFromEnv({ LLM_API_KEY: 'sk-live\ttab' }).apiKey).toBeUndefined();
    expect(llmConfigFromEnv({ LLM_API_KEY: 'sk-live\u0000' }).apiKey).toBeUndefined();
    expect(llmConfigFromEnv({ LLM_MODEL: 'model\nx' }).model).toBeUndefined();
    expect(llmConfigFromEnv({ LLM_API_KEY: '  sk-live  ', LLM_MODEL: ' model ' })).toMatchObject({ apiKey: 'sk-live', model: 'model' });
    // a trailing newline, as a secret file has, is whitespace and goes
    expect(llmConfigFromEnv({ LLM_API_KEY: 'sk-live\n' }).apiKey).toBe('sk-live');
  });

  it('the settings form refuses such a value for the key and the model', async () => {
    const settings = new LlmSettings(join(dir, 'settings', 'llm.json'));
    const env = llmConfigFromEnv({ LLM_BASE_URL: `${mockUrl}/v1` });
    expect(settings.candidate({}, env, { baseUrl: `${mockUrl}/v1`, apiKey: 'sk-live\nSECOND-LINE' })).toMatch(/^apiKey must be a single line/);
    expect(settings.candidate({}, env, { baseUrl: `${mockUrl}/v1`, apiKey: 'sk-live\u0000' })).toMatch(/^apiKey must be a single line/);
    expect(settings.candidate({}, env, { baseUrl: `${mockUrl}/v1`, model: 'model\ttab' })).toMatch(/^model must be a single line/);
    expect(settings.candidate({}, env, { baseUrl: `${mockUrl}/v1`, apiKey: 'sk-live', model: 'model' })).toMatchObject({ apiKey: 'sk-live', model: 'model' });
    // an empty value is how the form clears a field: not a control character
    expect(settings.candidate({ baseUrl: `${mockUrl}/v1`, profileBaseUrl: `${mockUrl}/v1`, apiKey: 'sk-live', model: 'model' }, env, { apiKey: '   ' })).toMatchObject({ apiKey: null });
    expect(settings.candidate({ baseUrl: `${mockUrl}/v1`, profileBaseUrl: `${mockUrl}/v1`, apiKey: 'sk-live', model: 'model' }, env, { model: '' })).toMatchObject({ model: undefined });
  });

  it('a settings file that already holds such a key: it is not used, and no route echoes it', async () => {
    const secret = 'sk-live-SECRET123\nSECOND-LINE';
    await settingsFile({ baseUrl: `${mockUrl}/v1`, profileBaseUrl: `${mockUrl}/v1`, apiKey: secret, model: 'mock-model' });
    app = await start();
    const status = await app.inject('/api/llm/status');
    expect(status.statusCode).toBe(200);
    expect(status.body).not.toContain('sk-live-SECRET123');
    expect(status.json()).toMatchObject({ hasApiKey: false, available: true, model: 'mock-model', source: { apiKey: 'none' } });
    const settingsView = await app.inject('/api/llm/settings');
    expect(settingsView.body).not.toContain('sk-live-SECRET123');
    // a deployment default (same base URL) is used when the stored key is dropped: a sound one is sent as a header, never
    // named in an error, and one with a line break is not taken either
    process.env.LLM_BASE_URL = `${mockUrl}/v1`;
    process.env.LLM_API_KEY = 'sk-env\nBROKEN';
    const withEnv = await app.inject('/api/llm/status');
    expect(withEnv.body).not.toContain('sk-env');
    expect(withEnv.json()).toMatchObject({ hasApiKey: false, source: { apiKey: 'none' } });
    process.env.LLM_API_KEY = 'sk-env-good';
    const good = await app.inject('/api/llm/status');
    expect(good.body).not.toContain('sk-env-good');
    expect(good.json()).toMatchObject({ hasApiKey: true, source: { apiKey: 'env' } });
    // the stored value is left as it is on disk: dropping it from a request is not a licence to rewrite the file
    expect(JSON.parse(await readFile(join(dir, 'settings', 'llm.json'), 'utf8')).apiKey).toBe(secret);
  });
});
