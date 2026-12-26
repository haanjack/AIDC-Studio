import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { homedir } from 'node:os';
import { z } from 'zod';
import { join, resolve } from 'node:path';
import { once } from 'node:events';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { isLoopbackHost } from './llmSettings.ts';
import { isLocalRequest, peerAddress } from './localRequest.ts';
import { writeFileAtomically } from './storage.ts';
import { acquireMutex } from './versions.ts';
import { snapshotSchema, type McpSettingsView, type McpShare } from './mcpSnapshot.ts';

const lifetimeMs = 30 * 60_000;

function localOnly(req: FastifyRequest, reply: FastifyReply) {
  reply.header('Cache-Control', 'no-store');
  // Even a valid collaboration secret must never turn a LAN browser into the desktop owner.
  if (!isLocalRequest(req) || !isLoopbackHost(peerAddress(req)) || !isLoopbackHost(req.hostname)
    || Object.keys(req.headers).some(h => h === 'forwarded' || h.startsWith('x-forwarded-'))) {
    return reply.code(403).send({ error: 'MCP sharing is only available on the local AIDC Studio computer.' });
  }
}

function clientConfig(locator: string): Pick<McpSettingsView, 'chatgpt' | 'claude'> {
  const command = process.execPath;
  const args = [join(import.meta.dirname, 'mcp-stdio.ts'), locator];
  const electron = !!process.versions.electron;
  const env = electron ? { ELECTRON_RUN_AS_NODE: '1' } : undefined;
  return {
    chatgpt: ['[mcp_servers.aidc_studio]', 'command = ' + JSON.stringify(command),
      'args = ' + JSON.stringify(args), ...(electron ? ['env = { ELECTRON_RUN_AS_NODE = "1" }'] : [])].join('\n'),
    claude: JSON.stringify({ mcpServers: { aidc_studio: { command, args, env } } }, null, 2),
  };
}

const publication = z.strictObject({ snapshot: snapshotSchema, persistent: z.boolean().default(false) });
const savedGrant = z.strictObject({ id: z.string().uuid(), publishedAt: z.number().int().positive(), snapshot: snapshotSchema });
type Grant = z.infer<typeof savedGrant>;

// A client never receives an AIDC API credential. The locator points at a dedicated,
// loopback-only reader and rotates on every publish or restart. Only an explicit
// persistent grant keeps a separate copy of the allowlisted results between launches.
export function registerMcp(app: FastifyInstance, dataDir: string, privateDir?: string) {
  const dir = privateDir ?? process.env.AIDC_MCP_PRIVATE_DIR ?? join(homedir(), '.aidc-studio', 'mcp');
  const key = createHash('sha256').update(resolve(dataDir)).digest('hex').slice(0, 24);
  const file = join(dir, key + '.json');
  const saved = join(dir, key + '.shared.json');
  const config = clientConfig(file);
  let current: { share: McpShare; listener: Server; timer?: NodeJS.Timeout } | undefined;
  let restoreFailed = false;
  const status = (): McpSettingsView => ({ ...config, share: current?.share ?? null, restoreFailed });
  async function forget() {
    try { await unlink(saved); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
    restoreFailed = false;
  }
  async function stop(id: string, shutdown = false) {
    if (!current || current.share.id !== id) return;
    if (!shutdown && current.share.expiresAt === null) await forget();
    const { listener, timer } = current;
    current = undefined;
    clearTimeout(timer);
    listener.close();
    listener.closeAllConnections();
    try {
      const owner = JSON.parse(await readFile(file, 'utf8'));
      if (owner.id === id) await unlink(file);
    } catch { /* A leftover locator cannot reopen a retired listener. */ }
  }
  const retire = async (id: string, shutdown = false) => {
    const unlock = await acquireMutex('mcp:' + file);
    try {
      if (restoreFailed && id === 'saved') await forget();
      else await stop(id, shutdown);
    } finally { unlock(); }
  };

  async function start(grant: Grant, mode: 'temporary' | 'persistent' | 'restore') {
    const { id, publishedAt, snapshot } = grant;
    const expiresAt = mode === 'temporary' ? publishedAt + lifetimeMs : null;
    const share: McpShare = {
      id, publishedAt, expiresAt, project: snapshot.project.name, hall: snapshot.hall.name,
      studies: (['energy', 'hydraulics', 'thermal'] as const).filter(name => snapshot[name] !== null),
    };
    const payload = JSON.stringify({ share, snapshot });
    const token = randomBytes(32).toString('hex');
    const listener = createServer({ requestTimeout: 4000, headersTimeout: 4000 }, (request, response) => {
      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('Connection', 'close');
      if (request.method !== 'GET' || request.url !== '/' || request.headers.origin ||
        request.headers.authorization !== 'Bearer ' + token || current?.share.id !== id ||
        (expiresAt !== null && Date.now() >= expiresAt)) {
        response.writeHead(403).end();
        return;
      }
      response.writeHead(200, { 'content-type': 'application/json' }).end(payload);
    });
    try {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      listener.listen(0, '127.0.0.1');
      await once(listener, 'listening');
      const address = listener.address();
      if (!address || typeof address === 'string') throw new Error('Loopback unavailable');
      if (current) await stop(current.share.id);
      if (restoreFailed) await forget();
      await writeFileAtomically(file, JSON.stringify({ id, port: address.port, token, expiresAt }), 0o600);
      if (mode === 'persistent') await writeFileAtomically(saved, JSON.stringify(grant), 0o600);
      const timer = expiresAt === null ? undefined : setTimeout(() => void retire(id), lifetimeMs).unref();
      current = { share, listener, timer };
    } catch (e) {
      listener.close();
      throw e;
    }
  }
  app.addHook('onReady', async () => {
    try {
      const grant = savedGrant.parse(JSON.parse(await readFile(saved, 'utf8')));
      await start(grant, 'restore');
    } catch (e) {
      restoreFailed = (e as NodeJS.ErrnoException).code !== 'ENOENT';
    }
  });
  app.addHook('onClose', async () => { if (current) await retire(current.share.id, true); });

  app.get('/api/mcp', async (req, reply) => localOnly(req, reply) ?? status());
  app.delete<{ Params: { id: string } }>('/api/mcp/:id', async (req, reply) => {
    if (localOnly(req, reply)) return reply;
    await retire(req.params.id);
    return status();
  });
  // The 129,024-GPU Helios example needs 15.2 MiB before optional studies.
  // Reject remote requests before buffering the body. Other routes keep their limits.
  app.put('/api/mcp', {
    bodyLimit: 24 * 1024 * 1024,
    onRequest(req, reply, done) { if (!localOnly(req, reply)) done(); },
  }, async (req, reply) => {
    const parsed = publication.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid AIDC snapshot' });
    const release = await acquireMutex('mcp:' + file);
    try {
      await start({ id: randomUUID(), publishedAt: Date.now(), snapshot: parsed.data.snapshot },
        parsed.data.persistent ? 'persistent' : 'temporary');
      return status();
    } catch {
      return reply.code(503).send({ error: 'Could not open the local MCP channel' });
    } finally { release(); }
  });
}
