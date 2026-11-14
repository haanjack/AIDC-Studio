import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { appendFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { delimiter, join, resolve } from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { inspectSceneGlb, type NativeViewSession } from '@aidc/core';
import { REPO_ROOT } from './paths.ts';

/** Server-owned executable/configuration. None of these paths or arguments come from HTTP. */
export interface NativeViewOptions {
  engine?: string;
  engineArgs?: string[];
  projectDir?: string;
  sessionDir?: string;
  startupTimeoutMs?: number;
}

function localHost(value: string) { return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(value.toLowerCase()); }
function localRequest(req: FastifyRequest) {
  if (!['127.0.0.1', '::1'].includes(req.ip.replace(/^::ffff:/, ''))) return false;
  try {
    if (!localHost(new URL(`http://${req.headers.host}`).hostname)) return false;
    return !req.headers.origin || localHost(new URL(req.headers.origin).hostname);
  } catch { return false; }
}

function findEngine(): string | undefined {
  if (process.env.AIDC_GODOT_BIN) return resolve(process.env.AIDC_GODOT_BIN);
  const bundled = join(REPO_ROOT, 'engines', 'godot', 'bin', process.platform === 'win32' ? 'godot.exe' : 'godot');
  if (existsSync(bundled)) return bundled;
  const portable = join(REPO_ROOT, '_workspace', 'graphics-tools', 'godot');
  try {
    const name = readdirSync(portable).sort().find(n => /^Godot_v.*-stable_win64\.exe$/i.test(n));
    if (name) return join(portable, name);
  } catch { /* optional development installation */ }
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    for (const name of process.platform === 'win32' ? ['godot.exe', 'godot4.exe'] : ['godot', 'godot4']) {
      const candidate = join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }
}

async function atomicJson(path: string, value: unknown) {
  const temp = `${path}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(value));
  await rename(temp, path);
}

interface OwnedSession { value: NativeViewSession; dir: string; child?: ChildProcess; sequence: number; logs: string; stop?: ReturnType<typeof setTimeout> }
const terminal = (value: NativeViewSession) => value.phase === 'closed' || value.phase === 'error';

export async function registerNativeViewRoutes(app: FastifyInstance, defaults: { dataDir: string; templatesRoot: string }, opts: NativeViewOptions = {}) {
  const engine = opts.engine ?? findEngine();
  const projectDir = opts.projectDir ?? join(defaults.templatesRoot, 'godot');
  const root = opts.sessionDir ?? join(defaults.dataDir, '.native-view');
  const sessions = new Map<string, OwnedSession>();
  const uploads = new Map<string, { path: string; byteLength: number; sha256: string; offset: number; quality: string; scale: number; backend: string; busy: boolean; expiry: ReturnType<typeof setTimeout> }>();
  let opening = false;
  const available = () => !!engine && existsSync(engine) && existsSync(join(projectDir, 'fidelity.tscn'));

  const control = async (session: OwnedSession, kind: 'stale' | 'close') => {
    if (terminal(session.value)) return;
    await atomicJson(join(session.dir, 'control.json'), { schema: 'aidc.native-control/1', sessionId: session.value.id, sequence: ++session.sequence, kind });
    session.value.phase = kind === 'close' ? 'closing' : 'stale';
    if (kind === 'close' && !session.stop) session.stop = setTimeout(() => session.child?.kill(), 3500);
  };
  const refresh = async (session: OwnedSession) => {
    if (terminal(session.value) || session.value.phase === 'closing') return session.value;
    try {
      const path = join(session.dir, 'state.json');
      if ((await stat(path)).size > 65536) throw new Error('Native state is too large');
      const state = JSON.parse(await readFile(path, 'utf8'));
      if (state.schema !== 'aidc.native-state/1' || state.sessionId !== session.value.id || state.sourceSha256 !== session.value.sourceSha256) throw new Error('Native source identity mismatch');
      if (state.phase === 'error') throw new Error(String(state.error ?? 'Native renderer failed'));
      if (state.phase === 'ready') {
        if (!['forward_plus', 'gl_compatibility', 'mobile'].includes(state.renderer) || typeof state.adapter !== 'string' || !state.adapter || state.rendered !== true) throw new Error('Native renderer did not verify a desktop frame');
        if (session.value.phase === 'starting') session.value.phase = 'ready';
        session.value.adapter = state.adapter;
        session.value.renderer = state.renderer;
        session.value.readyAt ??= new Date().toISOString();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        session.value.phase = 'error'; session.value.error = error instanceof Error ? error.message : String(error); session.child?.kill();
      }
    }
    return session.value;
  };

  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
  const gate = async (req: FastifyRequest, reply: import('fastify').FastifyReply) => {
    if (!localRequest(req)) return reply.code(403).send({ error: 'Native rendering requires the local app on this PC.' });
  };
  app.get('/api/native-view', { preHandler: gate }, async () => ({ available: available(), reason: available() ? null : 'Godot is not configured on this PC. Set AIDC_GODOT_BIN to the engine executable.', active: [...sessions.values()].filter(s => !terminal(s.value)).map(s => s.value) }));

  const launch = async (bytes: Buffer, quality: string, scale: number, backend: string) => {
    if (!available()) throw Object.assign(new Error('Godot is not configured on this PC.'), { statusCode: 503 });
    if (opening || [...sessions.values()].some(s => !terminal(s.value))) throw Object.assign(new Error('Close the current native view before opening another.'), { statusCode: 409 });
    if (!['normal', 'high'].includes(quality) || ![.5, .75, 1, 1.25].includes(scale) || !['forward_plus', 'gl_compatibility'].includes(backend) || !Buffer.isBuffer(bytes)) throw Object.assign(new Error('Invalid native-view options or binary scene.'), { statusCode: 400 });
    opening = true;
    try {
      let review;
      try { ({ review } = inspectSceneGlb(bytes)); } catch (error) { throw Object.assign(new Error(error instanceof Error ? error.message : String(error)), { statusCode: 400 }); }
      if (review.view !== 'project' || !review.project || review.quality.detailed !== true) throw Object.assign(new Error('Native rendering requires a detailed project snapshot.'), { statusCode: 400 });
      const id = randomUUID(), dir = join(root, id), sourceSha256 = createHash('sha256').update(bytes).digest('hex');
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, 'scene.glb'), bytes);
      const session: OwnedSession = { dir, logs: '', sequence: 0, value: { id, phase: 'starting', sourceSha256, project: review.project, startedAt: new Date().toISOString(), quality: quality as 'normal' | 'high', renderScale: scale } };
      sessions.set(id, session);
      for (const [key, old] of sessions) if (sessions.size > 16 && terminal(old.value)) sessions.delete(key);
      const child = spawn(engine!, [...(opts.engineArgs ?? []), '--path', projectDir, '--rendering-method', backend, '--scene', 'res://fidelity.tscn', '--', `--handoff=${join(dir, 'scene.glb')}`, `--quality=${quality}`, `--render-scale=${scale}`, `--bridge-session=${id}`, `--bridge-state=${join(dir, 'state.json')}`, `--bridge-control=${join(dir, 'control.json')}`], { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
      session.child = child;
      const timer = setTimeout(() => { void refresh(session).then(() => {
        if (!terminal(session.value) && session.value.phase !== 'closing' && !session.value.readyAt) {
          session.value.phase = 'error'; session.value.error = 'Native renderer did not become ready before the startup deadline.'; child.kill();
        }
      }); }, opts.startupTimeoutMs ?? 120000);
      const append = (data: Buffer) => { session.logs = (session.logs + data.toString()).slice(-8000); };
      child.stdout?.on('data', append); child.stderr?.on('data', append);
      child.once('error', error => { session.value.phase = 'error'; session.value.error = error.message; clearTimeout(timer); });
      child.once('exit', code => {
        clearTimeout(timer); if (session.stop) clearTimeout(session.stop);
        if (session.value.phase !== 'error') {
          const expected = code === 0 || session.value.phase === 'closing';
          session.value.phase = expected ? 'closed' : 'error';
          if (!expected) session.value.error = `Godot exited (${code}). ${session.logs.slice(-1500)}`;
        }
      });
      return session.value;
    } finally { opening = false; }
  };

  app.post<{ Querystring: { quality?: string; scale?: string; backend?: string } }>('/api/native-view/sessions', { preHandler: gate }, async (req, reply) => {
    return reply.code(202).send(await launch(req.body as Buffer, req.query.quality ?? 'normal', Number(req.query.scale ?? '1'), req.query.backend ?? 'forward_plus'));
  });

  // Bounded binary parts avoid duplicating a whole detailed scene in browser/protocol buffers.
  const discardUpload = async (id: string) => {
    const upload = uploads.get(id);
    if (!upload) return;
    clearTimeout(upload.expiry); uploads.delete(id); await rm(upload.path, { force: true });
  };
  app.post<{ Body: { byteLength?: number; sha256?: string; quality?: string; scale?: number; backend?: string } }>('/api/native-view/uploads', { preHandler: gate, bodyLimit: 2048 }, async (req, reply) => {
    if (!available()) return reply.code(503).send({ error: 'Godot is not configured on this PC.' });
    if (uploads.size >= 2) return reply.code(409).send({ error: 'A scene transfer is already in progress.' });
    const { byteLength, sha256, quality = 'normal', scale = 1, backend = 'forward_plus' } = req.body ?? {};
    if (!Number.isInteger(byteLength) || byteLength! < 20 || byteLength! > 256 * 1024 * 1024 || !/^[a-f0-9]{64}$/.test(sha256 ?? '') || !['normal', 'high'].includes(quality) || ![.5, .75, 1, 1.25].includes(scale) || !['forward_plus', 'gl_compatibility'].includes(backend)) return reply.code(400).send({ error: 'Invalid scene transfer.' });
    const id = randomUUID(), path = join(root, `.upload-${id}.glb`);
    await mkdir(root, { recursive: true }); await writeFile(path, Buffer.alloc(0), { flag: 'wx' });
    const expiry = setTimeout(() => { void discardUpload(id).catch(error => app.log.error(error)); }, 10 * 60 * 1000);
    expiry.unref();
    uploads.set(id, { path, byteLength: byteLength!, sha256: sha256!, quality, scale, backend, offset: 0, busy: false, expiry });
    return reply.code(201).send({ id, chunkBytes: 4 * 1024 * 1024 });
  });
  app.put<{ Params: { id: string }; Querystring: { offset?: string } }>('/api/native-view/uploads/:id', { preHandler: gate, bodyLimit: 4 * 1024 * 1024 }, async (req, reply) => {
    const upload = uploads.get(req.params.id);
    if (!upload) return reply.code(404).send({ error: 'Scene transfer not found.' });
    const bytes = req.body as Buffer, offset = Number(req.query.offset);
    if (upload.busy || !Number.isSafeInteger(offset) || offset !== upload.offset) return reply.code(409).send({ error: 'Scene transfer offset mismatch.' });
    if (!Buffer.isBuffer(bytes) || !bytes.length || upload.offset + bytes.length > upload.byteLength) return reply.code(400).send({ error: 'Invalid scene transfer part.' });
    upload.busy = true;
    try { await appendFile(upload.path, bytes); upload.offset += bytes.length; }
    catch (error) { await discardUpload(req.params.id); throw error; }
    finally { upload.busy = false; }
    return { offset: upload.offset };
  });
  app.post<{ Params: { id: string } }>('/api/native-view/uploads/:id/open', { preHandler: gate }, async (req, reply) => {
    const upload = uploads.get(req.params.id);
    if (!upload) return reply.code(404).send({ error: 'Scene transfer not found.' });
    if (upload.busy || upload.offset !== upload.byteLength) return reply.code(409).send({ error: 'Scene transfer is incomplete.' });
    upload.busy = true;
    let result: NativeViewSession;
    try {
      const bytes = await readFile(upload.path);
      if (bytes.length !== upload.byteLength || createHash('sha256').update(bytes).digest('hex') !== upload.sha256) throw Object.assign(new Error('Transferred scene SHA256 mismatch.'), { statusCode: 400 });
      result = await launch(bytes, upload.quality, upload.scale, upload.backend);
    } finally { await discardUpload(req.params.id); }
    return reply.code(202).send(result);
  });
  app.delete<{ Params: { id: string } }>('/api/native-view/uploads/:id', { preHandler: gate }, async (req, reply) => {
    if (uploads.get(req.params.id)?.busy) return reply.code(409).send({ error: 'Scene transfer part is still being written.' });
    await discardUpload(req.params.id); return { cancelled: true };
  });

  app.get<{ Params: { id: string } }>('/api/native-view/sessions/:id', { preHandler: gate }, async (req, reply) => {
    const session = sessions.get(req.params.id);
    return session ? await refresh(session) : reply.code(404).send({ error: 'Native view session not found.' });
  });
  app.post<{ Params: { id: string }; Body: { kind?: string } }>('/api/native-view/sessions/:id/control', { preHandler: gate }, async (req, reply) => {
    const session = sessions.get(req.params.id);
    if (!session) return reply.code(404).send({ error: 'Native view session not found.' });
    if (req.body?.kind !== 'stale' && req.body?.kind !== 'close') return reply.code(400).send({ error: 'Unknown native control.' });
    await control(session, req.body.kind);
    return session.value;
  });
  app.addHook('onClose', async () => {
    for (const id of uploads.keys()) await discardUpload(id);
    await Promise.all([...sessions.values()].map(async session => {
      const child = session.child;
      if (!child || child.exitCode !== null || child.pid === undefined) return;
      let timeout: ReturnType<typeof setTimeout>;
      const exited = new Promise<void>(resolve => {
        child.once('exit', () => resolve());
        timeout = setTimeout(() => { child.kill(); resolve(); }, 4000);
      });
      await control(session, 'close').catch(() => child.kill());
      await exited;
      clearTimeout(timeout!); if (session.stop) clearTimeout(session.stop);
    }));
  });
}
