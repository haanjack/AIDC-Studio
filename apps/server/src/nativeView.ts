import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { appendFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { delimiter, join, resolve } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { inspectSceneGlb, nativeFieldContext, verifyNativeField, NATIVE_SCENE_MAX_BYTES, type NativeViewSession } from '@aidc/core';
import { REPO_ROOT } from './paths.ts';
import { isLocalRequest } from './localRequest.ts';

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
  if (!isLocalRequest(req)) return false;
  try {
    const own = new URL(`http://${req.headers.host}`);
    if (!localHost(own.hostname)) return false;
    // the app's own origin only: another port of this computer is another origin too (as app.ts has it; the server's hook
    // refuses it first — this gate is what stands when the routes are mounted on their own)
    if (!req.headers.origin) return true;
    const origin = new URL(req.headers.origin);
    return (origin.protocol === 'http:' || origin.protocol === 'https:') && origin.host === own.host;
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

interface OwnedSession { value: NativeViewSession; dir: string; child?: ChildProcess; sequence: number; logs: string; stop?: ReturnType<typeof setTimeout>; forceKill?: ReturnType<typeof setTimeout> }
interface TransferPart { path: string; byteLength: number; sha256: string; offset: number }
interface SceneTransfer extends TransferPart { quality: string; scale: number; backend: string; busy: boolean; expired?: boolean; expiry: ReturnType<typeof setTimeout>; field?: TransferPart }
const terminal = (value: NativeViewSession) => value.phase === 'closed' || value.phase === 'error';

export async function registerNativeViewRoutes(app: FastifyInstance, defaults: { dataDir: string; templatesRoot: string }, opts: NativeViewOptions = {}) {
  const engine = opts.engine ?? findEngine();
  const projectDir = opts.projectDir ?? join(defaults.templatesRoot, 'godot');
  const root = opts.sessionDir ?? join(defaults.dataDir, '.native-view');
  const sessions = new Map<string, OwnedSession>();
  const uploads = new Map<string, SceneTransfer>();
  let pendingUploads = 0;
  let opening = false;
  let shuttingDown = false;
  // Remove any orphaned session/upload payloads left behind by a previous crashed server process.
  await rm(root, { recursive: true, force: true }).catch(() => undefined);
  const available = () => !shuttingDown && !!engine && existsSync(engine) && existsSync(join(projectDir, 'fidelity.tscn'));

  const killSession = (session: OwnedSession) => {
    const child = session.child;
    if (!child || child.exitCode !== null) return;
    child.kill();
    if (!session.forceKill) {
      session.forceKill = setTimeout(() => {
        if (child.exitCode === null) child.kill('SIGKILL');
      }, 3000);
      session.forceKill.unref();
    }
  };

  const control = async (session: OwnedSession, kind: 'stale' | 'close') => {
    if (terminal(session.value)) return;
    await atomicJson(join(session.dir, 'control.json'), { schema: 'aidc.native-control/1', sessionId: session.value.id, sequence: ++session.sequence, kind });
    session.value.phase = kind === 'close' ? 'closing' : 'stale';
    if (kind === 'close' && !session.stop) session.stop = setTimeout(() => killSession(session), 3500);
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
        if (session.value.field) {
          const expected = session.value.field, actual = state.field;
          if (!actual || actual.provenance !== 'solver' || actual.field_sha256 !== expected.sha256 || actual.input_sha256 !== expected.inputSha256 || actual.case !== expected.caseKind || actual.solver_version !== session.value.analysis?.solverVersion
            || actual.converged !== expected.converged || !Number.isInteger(actual.count) || actual.count < 0 || actual.count > 20000
            || !['GPU compute + resident state textures', 'CPU integration + MultiMesh rendering'].includes(actual.execution)) throw new Error('Native field acknowledgement mismatch');
          expected.phase = 'ready'; expected.execution = actual.execution; expected.count = actual.count;
        } else if (state.field?.provenance === 'solver') throw new Error('Unexpected native field acknowledgement');
        if (session.value.phase === 'starting') session.value.phase = 'ready';
        session.value.adapter = state.adapter;
        session.value.renderer = state.renderer;
        session.value.readyAt ??= new Date().toISOString();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        session.value.phase = 'error'; session.value.error = error instanceof Error ? error.message : String(error); killSession(session);
      }
    }
    return session.value;
  };

  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
  const gate = async (req: FastifyRequest, reply: import('fastify').FastifyReply) => {
    if (!localRequest(req)) return reply.code(403).send({ error: 'Native rendering requires the local app on this PC.' });
  };
  app.get('/api/native-view', { onRequest: gate }, async () => ({ available: available(), reason: available() ? null : 'Godot is not configured on this PC. Set AIDC_GODOT_BIN to the engine executable.', active: [...sessions.values()].filter(s => !terminal(s.value)).map(s => s.value) }));

  const launch = async (bytes: Buffer, quality: string, scale: number, backend: string, field?: { bytes: Buffer; sha256: string }) => {
    if (!available()) throw Object.assign(new Error('Godot is not configured on this PC.'), { statusCode: 503 });
    if (opening || [...sessions.values()].some(s => !terminal(s.value))) throw Object.assign(new Error('Close the current native view before opening another.'), { statusCode: 409 });
    if (!['normal', 'high'].includes(quality) || ![.5, .75, 1, 1.25].includes(scale) || !['forward_plus', 'gl_compatibility'].includes(backend) || !Buffer.isBuffer(bytes) || bytes.length>NATIVE_SCENE_MAX_BYTES) throw Object.assign(new Error('Invalid native-view options or binary scene.'), { statusCode: 400 });
    opening = true;
    try {
      let review, analysis;
      try { ({ review, analysis } = inspectSceneGlb(bytes)); } catch (error) { throw Object.assign(new Error(error instanceof Error ? error.message : String(error)), { statusCode: 400 }); }
      if (review.view !== 'project' || !review.project || review.quality.detailed !== true) throw Object.assign(new Error('Native rendering requires a detailed project snapshot.'), { statusCode: 400 });
      const id = randomUUID(), dir = join(root, id), sourceSha256 = createHash('sha256').update(bytes).digest('hex');
      let playback: NativeViewSession['field'];
      try {
        if (!!field !== !!analysis) throw new Error('A CFD scene requires its matching field transfer.');
        if (field) {
          const parsed = await verifyNativeField(field.bytes, field.sha256, sourceSha256);
          if (JSON.stringify(nativeFieldContext(parsed.header)) !== JSON.stringify(analysis)) throw new Error('Field does not match the selected scene analysis.');
          playback = { phase: 'loading', sha256: parsed.sha256, inputSha256: parsed.header.inputSha256, caseKind: parsed.header.caseKind, converged: parsed.header.converged };
        }
      } catch (error) { throw Object.assign(new Error(error instanceof Error ? error.message : String(error)), { statusCode: 400 }); }
      let sessionDirCreated = false;
      try {
        await mkdir(dir, { recursive: true });
        sessionDirCreated = true;
        await writeFile(join(dir, 'scene.glb'), bytes);
        if (field) await writeFile(join(dir, 'field.aidf'), field.bytes);
        if (shuttingDown) throw Object.assign(new Error('The desktop app is closing.'), { statusCode: 503 });
      } catch (error) {
        if (sessionDirCreated) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
        throw error;
      }
      const session: OwnedSession = { dir, logs: '', sequence: 0, value: { id, phase: 'starting', sourceSha256, project: review.project, startedAt: new Date().toISOString(), quality: quality as 'normal' | 'high', renderScale: scale, ...(analysis ? { analysis, field: playback } : {}) } };
      sessions.set(id, session);
      for (const [key, old] of sessions) if (sessions.size > 16 && terminal(old.value)) sessions.delete(key);
      const child = spawn(engine!, [...(opts.engineArgs ?? []), '--path', projectDir, '--rendering-method', backend, '--scene', 'res://fidelity.tscn', '--', `--handoff=${join(dir, 'scene.glb')}`, `--quality=${quality}`, `--render-scale=${scale}`, `--bridge-session=${id}`, `--bridge-state=${join(dir, 'state.json')}`, `--bridge-control=${join(dir, 'control.json')}`, ...(field ? [`--field=${join(dir, 'field.aidf')}`, `--field-sha=${field.sha256}`] : [])], { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
      session.child = child;
      const timer = setTimeout(() => { void refresh(session).then(() => {
        if (!terminal(session.value) && session.value.phase !== 'closing' && !session.value.readyAt) {
          session.value.phase = 'error'; session.value.error = 'Native renderer did not become ready before the startup deadline.'; killSession(session);
        }
      }); }, opts.startupTimeoutMs ?? 120000);
      const append = (data: Buffer) => { session.logs = (session.logs + data.toString()).slice(-8000); };
      child.stdout?.on('data', append); child.stderr?.on('data', append);
      child.once('error', error => {
        session.value.phase = 'error'; session.value.error = error.message; clearTimeout(timer);
        if (session.stop) clearTimeout(session.stop);
        if (session.forceKill) clearTimeout(session.forceKill);
        if (child.pid === undefined) void rm(session.dir, { recursive: true, force: true }).catch(() => undefined);
      });
      child.once('exit', code => {
        clearTimeout(timer); if (session.stop) clearTimeout(session.stop); if (session.forceKill) clearTimeout(session.forceKill);
        if (session.value.phase !== 'error') {
          const expected = code === 0 || session.value.phase === 'closing';
          session.value.phase = expected ? 'closed' : 'error';
          if (!expected) session.value.error = `Godot exited (${code}). ${session.logs.slice(-1500)}`;
        }
        void rm(session.dir, { recursive: true, force: true }).catch(() => undefined);
      });
      return session.value;
    } finally { opening = false; }
  };

  app.post<{ Querystring: { quality?: string; scale?: string; backend?: string } }>('/api/native-view/sessions', { onRequest: gate, bodyLimit: NATIVE_SCENE_MAX_BYTES }, async (req, reply) => {
    return reply.code(202).send(await launch(req.body as Buffer, req.query.quality ?? 'normal', Number(req.query.scale ?? '1'), req.query.backend ?? 'forward_plus'));
  });

  // Bounded binary parts avoid duplicating a whole detailed scene in browser/protocol buffers.
  const discardUpload = async (id: string, force = false) => {
    const upload = uploads.get(id);
    if (!upload) return;
    if (upload.busy && !force) {
      upload.expired = true;
      return;
    }
    clearTimeout(upload.expiry); uploads.delete(id); await rm(upload.path, { force: true }).catch(() => undefined);
    if (upload.field) await rm(upload.field.path, { force: true }).catch(() => undefined);
  };
  app.post<{ Body: { byteLength?: number; sha256?: string; quality?: string; scale?: number; backend?: string; field?: { byteLength?: number; sha256?: string } } }>('/api/native-view/uploads', { onRequest: gate, bodyLimit: 2048 }, async (req, reply) => {
    if (!available()) return reply.code(503).send({ error: 'Godot is not configured on this PC.' });
    if (uploads.size + pendingUploads >= 2) return reply.code(409).send({ error: 'A scene transfer is already in progress.' });
    const { byteLength, sha256, quality = 'normal', scale = 1, backend = 'forward_plus', field } = req.body ?? {};
    if (!Number.isInteger(byteLength) || byteLength! < 20 || byteLength! > NATIVE_SCENE_MAX_BYTES || !/^[a-f0-9]{64}$/.test(sha256 ?? '') || !['normal', 'high'].includes(quality) || ![.5, .75, 1, 1.25].includes(scale) || !['forward_plus', 'gl_compatibility'].includes(backend)) return reply.code(400).send({ error: 'Invalid scene transfer.' });
    if (field !== undefined && (!field || !Number.isInteger(field.byteLength) || field.byteLength! < 16 || field.byteLength! > 256 * 1024 * 1024 || !/^[a-f0-9]{64}$/.test(field.sha256 ?? ''))) return reply.code(400).send({ error: 'Invalid field transfer.' });
    const id = randomUUID(), path = join(root, `.upload-${id}.glb`);
    const fieldPart = field ? { path: `${path}.aidf`, byteLength: field.byteLength!, sha256: field.sha256!, offset: 0 } : undefined;
    pendingUploads++;
    try {
      await mkdir(root, { recursive: true });
      await writeFile(path, Buffer.alloc(0), { flag: 'wx' });
      if (fieldPart) await writeFile(fieldPart.path, Buffer.alloc(0), { flag: 'wx' });
    } catch (error) {
      await rm(path, { force: true }).catch(() => undefined);
      if (fieldPart) await rm(fieldPart.path, { force: true }).catch(() => undefined);
      throw error;
    } finally {
      pendingUploads--;
    }
    const expiry = setTimeout(() => { void discardUpload(id).catch(error => app.log.error(error)); }, 10 * 60 * 1000);
    expiry.unref();
    uploads.set(id, { path, byteLength: byteLength!, sha256: sha256!, quality, scale, backend, offset: 0, busy: false, expiry, field: fieldPart });
    return reply.code(201).send({ id, chunkBytes: 4 * 1024 * 1024 });
  });
  const appendPart = async (req: FastifyRequest<{ Params: { id: string }; Querystring: { offset?: string } }>, reply: FastifyReply, field: boolean) => {
    const upload = uploads.get(req.params.id);
    if (!upload) return reply.code(404).send({ error: 'Scene transfer not found.' });
    const part = field ? upload.field : upload;
    if (!part) return reply.code(404).send({ error: 'Field transfer not found.' });
    const bytes = req.body as Buffer, offset = Number(req.query.offset);
    if (upload.busy || !Number.isSafeInteger(offset) || offset !== part.offset) return reply.code(409).send({ error: 'Scene transfer offset mismatch.' });
    if (!Buffer.isBuffer(bytes) || !bytes.length || part.offset + bytes.length > part.byteLength) return reply.code(400).send({ error: 'Invalid scene transfer part.' });
    upload.busy = true;
    try { await appendFile(part.path, bytes); part.offset += bytes.length; }
    catch (error) { upload.busy = false; await discardUpload(req.params.id, true); throw error; }
    finally {
      upload.busy = false;
      if (upload.expired) await discardUpload(req.params.id, true);
    }
    if (upload.expired) return reply.code(410).send({ error: 'Scene transfer expired.' });
    return { offset: part.offset };
  };
  app.put<{ Params: { id: string }; Querystring: { offset?: string } }>('/api/native-view/uploads/:id', { onRequest: gate, bodyLimit: 4 * 1024 * 1024 }, (req, reply) => appendPart(req, reply, false));
  app.put<{ Params: { id: string }; Querystring: { offset?: string } }>('/api/native-view/uploads/:id/field', { onRequest: gate, bodyLimit: 4 * 1024 * 1024 }, (req, reply) => appendPart(req, reply, true));
  app.post<{ Params: { id: string } }>('/api/native-view/uploads/:id/open', { onRequest: gate }, async (req, reply) => {
    const upload = uploads.get(req.params.id);
    if (!upload) return reply.code(404).send({ error: 'Scene transfer not found.' });
    if (upload.busy || upload.offset !== upload.byteLength || (upload.field && upload.field.offset !== upload.field.byteLength)) return reply.code(409).send({ error: 'Scene/field transfer is incomplete.' });
    upload.busy = true;
    let result: NativeViewSession;
    try {
      const bytes = await readFile(upload.path);
      if (bytes.length !== upload.byteLength || createHash('sha256').update(bytes).digest('hex') !== upload.sha256) throw Object.assign(new Error('Transferred scene SHA256 mismatch.'), { statusCode: 400 });
      const field = upload.field ? { bytes: await readFile(upload.field.path), sha256: upload.field.sha256 } : undefined;
      result = await launch(bytes, upload.quality, upload.scale, upload.backend, field);
    } finally { upload.busy = false; await discardUpload(req.params.id, true); }
    return reply.code(202).send(result);
  });
  app.delete<{ Params: { id: string } }>('/api/native-view/uploads/:id', { onRequest: gate }, async (req, reply) => {
    if (uploads.get(req.params.id)?.busy) return reply.code(409).send({ error: 'Scene transfer part is still being written.' });
    await discardUpload(req.params.id); return { cancelled: true };
  });

  app.get<{ Params: { id: string } }>('/api/native-view/sessions/:id', { onRequest: gate }, async (req, reply) => {
    const session = sessions.get(req.params.id);
    return session ? await refresh(session) : reply.code(404).send({ error: 'Native view session not found.' });
  });
  app.post<{ Params: { id: string }; Body: { kind?: string } }>('/api/native-view/sessions/:id/control', { onRequest: gate }, async (req, reply) => {
    const session = sessions.get(req.params.id);
    if (!session) return reply.code(404).send({ error: 'Native view session not found.' });
    if (req.body?.kind !== 'stale' && req.body?.kind !== 'close') return reply.code(400).send({ error: 'Unknown native control.' });
    await control(session, req.body.kind);
    return session.value;
  });
  app.addHook('onClose', async () => {
    shuttingDown = true;
    for (const id of [...uploads.keys()]) await discardUpload(id, true);
    await Promise.all([...sessions.values()].map(async session => {
      const child = session.child;
      if (child && child.exitCode === null && child.pid !== undefined) {
        let timeout: ReturnType<typeof setTimeout>;
        const exited = new Promise<void>(resolve => {
          child.once('exit', () => resolve());
          timeout = setTimeout(() => {
            if (child.exitCode === null) child.kill('SIGKILL');
            resolve();
          }, 4000);
        });
        await control(session, 'close').catch(() => killSession(session));
        await exited;
        clearTimeout(timeout!);
        if (session.stop) clearTimeout(session.stop);
        if (session.forceKill) clearTimeout(session.forceKill);
      }
      await rm(session.dir, { recursive: true, force: true }).catch(() => undefined);
    }));
  });
}
