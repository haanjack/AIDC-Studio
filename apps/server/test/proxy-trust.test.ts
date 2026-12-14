import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../src/app.ts';
import { isLocalRequest, isTrustedProxy, namedClient, parseProxyTrust, plainAddress } from '../src/localRequest.ts';

// A reverse proxy on the server's own host forwards every client from 127.0.0.1, and nginx's default configuration leaves it
// there: Host is the upstream's own address, and no X-Forwarded-* is added. The local-only gates — the folder browser, the
// storage settings, the AI settings, native rendering — took a request by its peer and by the absence of proxy headers, so to
// them every caller of such a proxy was the server's own browser. Measured through one, without the shared secret:
//   GET  /api/settings/browse?path=/    200    the root of the server's file system
//   GET  /api/llm/settings              200
//   PUT  /api/settings/data-dir         past the gate (400 only for a folder that cannot be made)
// Nothing in such a request tells it from the local browser's. The server has to be told which peer is a proxy
// (AIDC_TRUST_PROXY); it then takes the client the proxy names, and nothing else, for the server's own.
const PROXY_HOST = { host: '127.0.0.1:8787' }; // as nginx's defaults leave the Host of what it forwards
const PROXY_PEER = '127.0.0.1';
const BROWSER_HOST = { host: 'localhost:8787' }; // the browser on the server computer
const BROWSER_PEER = '127.0.0.1';
/** what the four gates answer: the local-only ones let a local request through (the storage path then fails for a folder that cannot be made) */
async function gates(app: FastifyInstance, headers: Record<string, string>, remoteAddress: string) {
  const send = (method: 'GET' | 'PUT', url: string, payload?: object) => app.inject({ method, url, remoteAddress, headers, ...(payload ? { payload } : {}) }).then((res) => res.statusCode);
  return {
    browse: await send('GET', '/api/settings/browse?path=/'),
    storage: await send('PUT', '/api/settings/data-dir', { dataDir: '/nonexistent-xyz' }),
    ai: await send('GET', '/api/llm/settings'),
    native: await send('GET', '/api/native-view'),
  };
}
const OPEN = { browse: 200, storage: 400, ai: 200, native: 200 };
const CLOSED = { browse: 403, storage: 403, ai: 401, native: 403 };
const LOCAL_ONLY = ['browse', 'storage', 'ai'] as const;

describe('a reverse proxy on the server\'s own host', () => {
  let app: FastifyInstance;
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'aidc-proxy-'));
    delete process.env.AIDC_SHARED_SECRET;
    app = await buildServer({ dataDir: join(dir, 'projects'), catalogDir: join(dir, 'catalog'), webDist: join(dir, 'no-dist'), logger: false, seed: false });
  });
  afterAll(async () => {
    delete process.env.AIDC_TRUST_PROXY;
    await app.close();
    await rm(dir, { recursive: true, force: true });
  });
  afterEach(() => { delete process.env.AIDC_TRUST_PROXY; });

  it('is not told from the server\'s own browser — which is why it has to be named', async () => {
    expect(await gates(app, BROWSER_HOST, BROWSER_PEER)).toEqual(OPEN);
    expect(await gates(app, PROXY_HOST, PROXY_PEER)).toEqual(OPEN);
  });

  it('named as the proxy (AIDC_TRUST_PROXY=loopback), its callers are not local — those it names as loopback are', async () => {
    process.env.AIDC_TRUST_PROXY = 'loopback';
    // nginx's defaults: no client named
    expect(await gates(app, PROXY_HOST, PROXY_PEER)).toEqual(CLOSED);
    // a client elsewhere, named; and a forged loopback first, the true peer after it
    expect(await gates(app, { ...PROXY_HOST, 'x-forwarded-for': '203.0.113.9' }, PROXY_PEER)).toEqual(CLOSED);
    expect(await gates(app, { ...PROXY_HOST, 'x-forwarded-for': '127.0.0.1, 203.0.113.9' }, PROXY_PEER)).toEqual(CLOSED);
    expect(await gates(app, { ...PROXY_HOST, forwarded: 'for=203.0.113.9;proto=http, for=198.51.100.1' }, PROXY_PEER)).toEqual(CLOSED);
    // the server's own browser, through the proxy: named as loopback (X-Forwarded-For or Forwarded; an IPv6 loopback with a port)
    expect(await gates(app, { ...PROXY_HOST, 'x-forwarded-for': '203.0.113.9, 127.0.0.1' }, PROXY_PEER)).toEqual(OPEN);
    expect(await gates(app, { ...PROXY_HOST, forwarded: 'for=127.0.0.1;proto=http' }, PROXY_PEER)).toEqual(OPEN);
    expect(await gates(app, { ...PROXY_HOST, forwarded: 'for="[::1]:4711"' }, PROXY_PEER)).toEqual(OPEN);
    // a browser on the server computer that connects to the port directly is not told from the proxy either: it goes through the proxy
    const direct = await gates(app, BROWSER_HOST, BROWSER_PEER);
    for (const gate of LOCAL_ONLY) expect(direct[gate], gate).toBe(CLOSED[gate]);
    // and the proxy's own address, as a plain address
    process.env.AIDC_TRUST_PROXY = '127.0.0.1, ::1';
    expect(await gates(app, { ...PROXY_HOST, 'x-forwarded-for': '127.0.0.1' }, PROXY_PEER)).toEqual(OPEN);
    expect(await gates(app, PROXY_HOST, PROXY_PEER)).toEqual(CLOSED);
  });

  it('is not a client on the LAN saying it is local: only a peer named as a proxy speaks for its clients', async () => {
    process.env.AIDC_TRUST_PROXY = 'loopback';
    expect(await gates(app, { host: '192.168.1.30:8787', 'x-forwarded-for': '127.0.0.1' }, '192.168.1.25')).toEqual(CLOSED);
  });

  it('can be on another computer: named by address or IPv4 range, the proxy\'s peers are not the server\'s own', async () => {
    process.env.AIDC_TRUST_PROXY = '10.0.0.0/8, 192.168.1.5';
    // (the AI gate and native rendering also hold the Host to this computer: a proxy reached under its own address keeps them shut)
    const viaRange = await gates(app, { host: '10.1.2.3:8787', 'x-forwarded-for': '127.0.0.1' }, '10.1.2.3');
    expect(viaRange.browse).toBe(OPEN.browse); expect(viaRange.storage).toBe(OPEN.storage);
    const unnamed = await gates(app, { host: '10.1.2.3:8787', 'x-forwarded-for': '127.0.0.1' }, '11.2.3.4');
    expect(unnamed.browse).toBe(CLOSED.browse); expect(unnamed.storage).toBe(CLOSED.storage);
    const named = await gates(app, { host: '192.168.1.5:8787', 'x-forwarded-for': '127.0.0.1' }, '192.168.1.5');
    expect(named.browse).toBe(OPEN.browse); expect(named.storage).toBe(OPEN.storage);
    const beside = await gates(app, { host: '192.168.1.6:8787', 'x-forwarded-for': '127.0.0.1' }, '192.168.1.6');
    expect(beside.browse).toBe(CLOSED.browse); expect(beside.storage).toBe(CLOSED.storage);
    // a range that names no loopback address leaves the server's own browser as it was
    const local = await gates(app, BROWSER_HOST, BROWSER_PEER);
    for (const gate of LOCAL_ONLY) expect(local[gate], gate).toBe(OPEN[gate]);
  });
});

describe('AIDC_TRUST_PROXY is read, and only what it can be', () => {
  it('addresses, IPv4 ranges and `loopback`; a /0 is every address', () => {
    expect(parseProxyTrust(undefined)).toEqual({ loopback: false, addresses: new Set(), ranges: [] });
    expect(parseProxyTrust('  ')).toEqual({ loopback: false, addresses: new Set(), ranges: [] });
    const trust = parseProxyTrust(' Loopback , 10.0.0.5,::1, 192.168.0.0/16,0.0.0.0/0')!;
    expect(trust.loopback).toBe(true);
    expect([...trust.addresses]).toEqual(['10.0.0.5', '::1']);
    expect(trust.ranges).toHaveLength(2);
    expect(isTrustedProxy('::1', trust)).toBe(true);
    expect(isTrustedProxy('::ffff:127.0.0.1', trust)).toBe(true);
    expect(isTrustedProxy('[::FFFF:10.0.0.5]', trust)).toBe(true);
    expect(isTrustedProxy('192.168.0.0/16', trust)).toBe(false); // a range is not an address
    expect(isTrustedProxy('192.168.1.254', trust)).toBe(true);
    expect(isTrustedProxy('8.8.8.8', trust)).toBe(true); // /0
    const lan = parseProxyTrust('192.168.0.0/16')!;
    expect(isTrustedProxy('192.168.1.254', lan)).toBe(true);
    expect(isTrustedProxy('192.169.1.254', lan)).toBe(false);
    expect(isTrustedProxy('127.0.0.1', lan)).toBe(false);
    expect(isTrustedProxy('0.0.0.0/0', lan)).toBe(false);
    // a range written with an address in it is the range around that address
    const around = parseProxyTrust('10.0.0.5/24')!;
    expect(isTrustedProxy('10.0.0.200', around)).toBe(true);
    expect(isTrustedProxy('10.0.1.5', around)).toBe(false);
  });

  it.each(['garbage', '10.0.0.0/33', '10.0.0.0/-1', 'fd00::/8', 'localhost', 'loopback, oops', '1.2.3', '1.2.3.4/24/1'])('refuses %j', (value) => {
    expect(() => parseProxyTrust(value)).toThrow(`AIDC_TRUST_PROXY: not an address or an IPv4 range`);
  });

  it('stops the server before it listens on a value that cannot be read', async () => {
    process.env.AIDC_TRUST_PROXY = '10.0.0.0/40';
    try {
      await expect(buildServer({ logger: false, seed: false })).rejects.toThrow('AIDC_TRUST_PROXY: not an address or an IPv4 range: "10.0.0.0/40"');
    } finally {
      delete process.env.AIDC_TRUST_PROXY;
    }
  });
});

describe('the client a proxy names', () => {
  it('is the last address of X-Forwarded-For — the one the proxy added — or the last `for=` of Forwarded; nothing else', () => {
    expect(namedClient({ 'x-forwarded-for': '203.0.113.9' })).toBe('203.0.113.9');
    expect(namedClient({ 'x-forwarded-for': '127.0.0.1, 203.0.113.9' })).toBe('203.0.113.9');
    expect(namedClient({ 'x-forwarded-for': ['127.0.0.1', '198.51.100.1, 203.0.113.9'] })).toBe('203.0.113.9');
    expect(namedClient({ 'x-forwarded-for': '::ffff:203.0.113.9' })).toBe('203.0.113.9');
    expect(namedClient({ 'x-forwarded-for': '  "203.0.113.9"  ' })).toBe('203.0.113.9');
    expect(namedClient({ forwarded: 'for=192.0.2.43, for=198.51.100.1' })).toBe('198.51.100.1');
    expect(namedClient({ forwarded: 'by=203.0.113.43;for="192.0.2.1:4321";proto=https' })).toBe('192.0.2.1');
    expect(namedClient({ forwarded: 'for=192.0.2.60;proto=http, by=203.0.113.43 ;  FOR = "198.51.100.1" ' })).toBe('198.51.100.1');
    expect(namedClient({ forwarded: 'for="[2001:db8:cafe::17]:4711"' })).toBe('2001:db8:cafe::17');
    // X-Forwarded-For is read first, when both are there
    expect(namedClient({ forwarded: 'for=198.51.100.1', 'x-forwarded-for': '203.0.113.9' })).toBe('203.0.113.9');
    // no client, or none that is an address
    expect(namedClient({})).toBeNull();
    expect(namedClient({ host: '127.0.0.1:8787' })).toBeNull();
    expect(namedClient({ 'x-forwarded-for': 'unknown' })).toBeNull();
    expect(namedClient({ 'x-forwarded-for': ', ,' })).toBeNull();
    expect(namedClient({ forwarded: 'by=203.0.113.43;proto=https' })).toBeNull();
    expect(namedClient({ forwarded: 'for=unknown' })).toBeNull();
    expect(namedClient({ 'x-forwarded-host': 'studio.example' })).toBeNull();
  });

  it('makes a request local only when it is a loopback address; the proxy\'s other headers do not', () => {
    process.env.AIDC_TRUST_PROXY = 'loopback';
    try {
      expect(isLocalRequest({ ip: '127.0.0.1', headers: { 'x-forwarded-for': '127.0.0.1', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'studio.example', forwarded: 'for=127.0.0.1' } })).toBe(true);
      expect(isLocalRequest({ ip: '::ffff:127.0.0.1', headers: { 'x-forwarded-for': '::1' } })).toBe(true);
      expect(isLocalRequest({ ip: '127.0.0.1', headers: { 'x-forwarded-for': 'localhost' } })).toBe(false);
      expect(isLocalRequest({ ip: '127.0.0.1', headers: { 'x-forwarded-for': '127.0.0.2, 10.0.0.1' } })).toBe(false);
      expect(isLocalRequest({ ip: '127.0.0.1', headers: {} })).toBe(false);
    } finally {
      delete process.env.AIDC_TRUST_PROXY;
    }
    // without a proxy named: a loopback peer with no proxy speaking in the request, as before
    expect(isLocalRequest({ ip: '127.0.0.1', headers: {} })).toBe(true);
    expect(isLocalRequest({ ip: '::ffff:127.0.0.1', headers: { host: 'localhost:8787' } })).toBe(true);
    expect(isLocalRequest({ ip: '127.0.0.1', headers: { 'x-forwarded-for': '127.0.0.1' } })).toBe(false);
    expect(isLocalRequest({ ip: '127.0.0.1', headers: { 'x-forwarded-proto': 'https' } })).toBe(false);
    expect(isLocalRequest({ ip: '192.168.1.25', headers: {} })).toBe(false);
    expect(plainAddress('[::FFFF:127.0.0.1]')).toBe('127.0.0.1');
  });
});
