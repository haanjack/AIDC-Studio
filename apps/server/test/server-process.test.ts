// The server process itself (apps/server/src/main.ts), started the way the launchers and the desktop shell start it.
//
// Two things went wrong for a person at the keyboard, and nothing tested the process — only the Fastify app in-process:
//   · launched a second time (the launcher run again), it died with Node's raw error dump for EADDRINUSE: no word that an
//     AIDC Studio server was already running there, or where to find it;
//   · told to stop while a chat stream was open (POST /api/chat holds the response open), it waited for the stream — and
//     ignored every further Ctrl+C. The process stayed up until the stream timed out on its own, or, with a model that kept
//     sending, indefinitely. The desktop shell worked around this with a kill after 7 s.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = new URL('../../../', import.meta.url).pathname;
/** tsx loads the TypeScript of the server the way `npm run server` and the packaged (compiled) server do not: the process behaviour under test is the same. */
const START = ['--import', 'tsx', 'apps/server/src/main.ts'];

const children: ChildProcess[] = [];
const servers: Server[] = [];
afterEach(() => {
  for (const child of children.splice(0)) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  for (const server of servers.splice(0)) server.close();
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const freePort = () => new Promise<number>((resolve, reject) => {
  const s = createServer();
  servers.push(s);
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)); });
});

/** the server as a child process, on an empty data directory of its own */
function start(port: number, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'aidc-process-'));
  const child = spawn(process.execPath, [...START, '--port', String(port)], {
    cwd: ROOT, env: { ...process.env, AIDC_DATA_DIR: dir, AIDC_SEED: '0', AIDC_OPEN: '', ...env }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  let output = '';
  child.stdout!.on('data', (chunk) => { output += chunk; });
  child.stderr!.on('data', (chunk) => { output += chunk; });
  const exited = new Promise<{ code: number | null; signal: string | null }>((resolve) => child.once('exit', (code, signal) => {
    resolve({ code, signal });
    rmSync(dir, { recursive: true, force: true });
  }));
  return { child, exited, output: () => output };
}

/** resolves once the server answers /api/health with 200, or to false after `ms` */
async function waitHealthy(port: number, ms = 90_000): Promise<boolean> {
  for (const until = Date.now() + ms; Date.now() < until;) {
    if (await health(port) === 200) return true;
    await sleep(250);
  }
  return false;
}
function health(port: number): Promise<number | undefined> {
  return new Promise((resolve) => {
    const r = request({ host: '127.0.0.1', port, path: '/api/health', method: 'GET' }, (res) => { res.resume(); resolve(res.statusCode); });
    r.on('error', () => resolve(undefined));
    r.end();
  });
}
/** a model server that begins a stream and then says nothing: the chat route holds its response open */
function stallingModel(): Promise<number> {
  const model = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); req.resume(); });
  servers.push(model);
  return new Promise((resolve) => model.listen(0, '127.0.0.1', () => resolve((model.address() as { port: number }).port)));
}
/** opens a chat stream to the server and keeps it open */
function openChatStream(port: number) {
  const req = request({ host: '127.0.0.1', port, path: '/api/chat', method: 'POST', headers: { 'content-type': 'application/json' } }, (res) => res.on('data', () => undefined));
  req.on('error', () => undefined);
  req.end(JSON.stringify({ question: 'What is a CDU?', locale: 'en' }));
  return req;
}
async function firstExitWithin(exited: Promise<unknown>, ms: number) {
  return Promise.race([exited, sleep(ms).then(() => 'still running')]);
}

describe('the server process', () => {
  it('launched a second time on the same port, says that the port is taken and where the running server is — not Node\'s error dump', async () => {
    const port = await freePort();
    expect(await waitHealthy(port, 1000)).toBe(false); // (the port is free)
    const first = start(port);
    expect(await waitHealthy(port)).toBe(true);

    const second = start(port);
    const outcome = await firstExitWithin(second.exited, 60_000);
    expect(outcome).toEqual({ code: 1, signal: null });
    const output = second.output();
    expect(output).toMatch(/Port \d+ is already in use/);
    expect(output).toContain('an AIDC Studio server is already running');
    expect(output).toContain(`http://localhost:${port}`);
    expect(output).toMatch(/--port <PORT>/);
    // Node's own report of the failed listen is not what the launcher console shows
    expect(output).not.toMatch(/EADDRINUSE|syscall|errno/);
    // … and the first server is unharmed
    expect(await health(port)).toBe(200);
  }, 120_000);

  it('when something else holds the port — even something that never answers — it says so without naming AIDC Studio, and still stops', async () => {
    const port = await freePort();
    // another program on the port, which accepts the connection and then says nothing
    const occupant = createServer((req, res) => { /* never answers */ });
    servers.push(occupant);
    await new Promise<void>((resolve) => occupant.listen(port, '127.0.0.1', resolve));

    const second = start(port);
    const outcome = await firstExitWithin(second.exited, 30_000);
    expect(outcome, second.output()).toEqual({ code: 1, signal: null });
    const output = second.output();
    expect(output).toMatch(new RegExp('Port ' + port + ' is already in use\\.'));
    expect(output).not.toContain('an AIDC Studio server is already running');
    expect(output).toContain(`http://localhost:${port}`);
    expect(output).not.toMatch(/EADDRINUSE|syscall|errno/);
  }, 120_000);

  it('SIGTERM stops it as well — the signal of systemd, of kill, and of the desktop shell when the IPC route fails', async () => {
    const port = await freePort();
    const server = start(port);
    expect(await waitHealthy(port)).toBe(true);
    server.child.kill('SIGTERM');
    const outcome = await firstExitWithin(server.exited, 15_000);
    expect(outcome, server.output()).toEqual({ code: 0, signal: null });
    expect(server.output()).toMatch(/received SIGTERM, shutting down/);
    // … and nothing listens on the port afterwards
    expect(await health(port)).toBeUndefined();
  }, 120_000);

  it('told to stop with a chat stream open, stops within a short grace period', async () => {
    const port = await freePort();
    const modelPort = await stallingModel();
    const server = start(port, { LLM_BASE_URL: `http://127.0.0.1:${modelPort}/v1`, LLM_MODEL: 'mock', LLM_API_KEY: 'k' });
    expect(await waitHealthy(port)).toBe(true);
    const stream = openChatStream(port);
    // the stream is open: the response has begun and does not end
    await sleep(3000);
    expect(server.child.exitCode).toBeNull();

    server.child.kill('SIGINT');
    const outcome = await firstExitWithin(server.exited, 15_000);
    expect(outcome, server.output()).toEqual({ code: 0, signal: null });
    expect(server.output()).toMatch(/received SIGINT, shutting down/);
    stream.destroy();
  }, 120_000);

  it('asked to stop again while it is still stopping, stops at once', async () => {
    const port = await freePort();
    const modelPort = await stallingModel();
    const server = start(port, { LLM_BASE_URL: `http://127.0.0.1:${modelPort}/v1`, LLM_MODEL: 'mock', LLM_API_KEY: 'k' });
    expect(await waitHealthy(port)).toBe(true);
    const stream = openChatStream(port);
    await sleep(3000);

    server.child.kill('SIGINT');
    for (const until = Date.now() + 10_000; !/received SIGINT, shutting down/.test(server.output()) && Date.now() < until;) await sleep(100);
    expect(server.output()).toMatch(/received SIGINT, shutting down/);
    // still up, waiting for the stream — a second Ctrl+C used to be ignored
    server.child.kill('SIGINT');
    const outcome = await firstExitWithin(server.exited, 3000);
    expect(outcome, server.output()).toEqual({ code: 1, signal: null });
    expect(server.output()).toMatch(/while shutting down/);
    stream.destroy();
  }, 120_000);
});
