// Project storage settings: where the project store lives on this server.
//
// Resolution order (paths.ts): the AIDC_DATA_DIR environment variable beats the stored setting beats the
// default (<package>/data/projects; the desktop shell uses its userData folder). The stored setting is a
// single JSON file at a FIXED location — <package>/data/settings/data-dir.json — so it cannot be moved by
// the very path it overrides. It takes effect on the next server start; the desktop shell watches the file
// and restarts its child automatically.
//
// Routes:
//   GET /api/settings/data-dir  → { dataDir, source, defaultDir, override, overrideFile, envSet, autoRestart }
//   PUT /api/settings/data-dir  { dataDir: "/abs/path" | null }  (null removes the override)
//   GET /api/settings/browse?path=…  → { path, parent, dirs: [{name, path}] } — folder picker, one level at a time
//
// Changing the folder does NOT move existing projects: versions/locks/trash keep their sibling layout under
// the new root, the previous folder is left untouched. Only a loopback client or a caller carrying the LAN
// shared secret (AIDC_SHARED_SECRET, locks.ts) may change it — a remote client must never be able to
// repoint the project store of a server it can only reach over the network.
import type { FastifyInstance, FastifyReply } from 'fastify';
import { randomUUID } from 'node:crypto';
import type { Dirent } from 'node:fs';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { DEFAULT_DATA_DIR, readDataDirOverride } from './paths.ts';
import type { RouteContext } from './app.ts';
import { writeFileAtomically } from './storage.ts';
import { acquireMutex } from './versions.ts';

/** used by the storage dialog's folder browser: one directory level, names only (never file names). */
function isLoopbackClient(req: { ip?: string; headers?: Record<string, string | string[] | undefined> }): boolean {
  const h = req.headers;
  if (h && (h.forwarded || h['x-forwarded-for'] || h['x-forwarded-host'] || h['x-forwarded-proto'])) return false;
  const ip = String(req.ip ?? '').replace(/^::ffff:/, '').replace(/^::1$/, '127.0.0.1');
  return ip === '127.0.0.1' || ip === '[::1]';
}

export async function registerSettingsRoutes(app: FastifyInstance, ctx: RouteContext): Promise<void> {
  const overrideFile = ctx.dataDirOverrideFile;

  // folder browser for the storage dialog: directory names one level at a time, starting at the user's
  // home folder. Same write gate as PUT — a remote client must not be able to read the server's disk layout.
  app.get<{ Querystring: { path?: string } }>('/api/settings/browse', async (req, reply) => {
    if (!isLoopbackClient(req) && !process.env.AIDC_SHARED_SECRET) {
      return reply.code(403).send({ error: 'folder browsing is loopback-only: set AIDC_SHARED_SECRET on the server to allow it remotely' });
    }
    const asked = typeof req.query.path === 'string' && req.query.path.trim() ? req.query.path.trim() : homedir();
    if (asked.length > 4096) return reply.code(400).send({ error: 'path is too long (max 4096 chars)' });
    if (!isAbsolute(asked) || /^[\\/]{2}/.test(asked) || asked.includes('\0')) return reply.code(400).send({ error: 'path must be a local absolute path' });
    let entries: Dirent[] = [];
    try {
      entries = await readdir(asked, { withFileTypes: true });
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ENOTDIR') return reply.code(400).send({ error: 'not a folder' });
      if (code === 'ENOENT') return reply.code(400).send({ error: 'folder does not exist' });
      return reply.code(400).send({ error: `cannot open the folder: ${code ?? (e instanceof Error ? e.message : String(e))}` });
    }
    const MAX_BROWSE_DIRS = 2000;
    const dirs: { name: string; path: string }[] = [];
    for (const e of entries) {
      if (dirs.length >= MAX_BROWSE_DIRS) break;
      if (e.name.startsWith('.')) continue; // dotfiles stay private
      if (e.isDirectory()) {
        dirs.push({ name: e.name, path: join(asked, e.name) });
      } else if (e.isSymbolicLink()) {
        try {
          const st = await stat(join(asked, e.name));
          if (st.isDirectory()) dirs.push({ name: e.name, path: join(asked, e.name) });
        } catch { /* broken symlink or unreadable — skip */ }
      }
    }
    dirs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    const parent = dirname(asked);
    return { path: asked, parent: parent === asked ? null : parent, dirs };
  });

  app.get('/api/settings/data-dir', async () => ({
    dataDir: ctx.dataDir,
    source: ctx.dataDirSource,
    defaultDir: DEFAULT_DATA_DIR,
    override: readDataDirOverride(overrideFile) ?? null,
    overrideFile,
    envSet: !!process.env.AIDC_DATA_DIR,
    // the desktop shell restarts its server child when this file changes — the UI can then say "restarting…"
    autoRestart: process.env.AIDC_DESKTOP === '1',
  }));

  app.put('/api/settings/data-dir', { bodyLimit: 8 * 1024 }, async (req, reply: FastifyReply) => {
    // same write gate as the LLM settings: loopback client or the LAN shared secret — never a plain remote client
    if (!isLoopbackClient(req) && !process.env.AIDC_SHARED_SECRET) {
      return reply.code(403).send({ error: 'Storage settings are read-only from the LAN: set AIDC_SHARED_SECRET on the server to allow changing them remotely' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body !== 'object' || Array.isArray(body)) return reply.code(400).send({ error: 'body must be an object' });

    // reset to the deployment default: remove the stored override
    const unlock = await acquireMutex(`settings:${overrideFile}`);
    try {
      if (body.dataDir === null || body.dataDir === '') {
        await rm(overrideFile, { force: true });
        return { ok: true, cleared: true, restartRequired: true, envPrecedence: process.env.AIDC_DATA_DIR !== undefined };
      }

      if (typeof body.dataDir !== 'string') return reply.code(400).send({ error: 'dataDir must be an absolute path string (or null to reset)' });
      const next = body.dataDir.trim();
      if (!next) return reply.code(400).send({ error: 'dataDir must not be empty (or null to reset)' });
      if (next.length > 4096) return reply.code(400).send({ error: 'dataDir is too long (max 4096 chars)' });
      // absolute local path only (must match paths.ts isAbsolute on this OS and never target UNC shares)
      if (!isAbsolute(next) || /^[\\/]{2}/.test(next) || next.includes('\0')) return reply.code(400).send({ error: 'dataDir must be a local absolute path' });
      try {
        await mkdir(next, { recursive: true }); // validates that the server can create the folder
      } catch (e) {
        return reply.code(400).send({ error: `cannot create the folder: ${e instanceof Error ? e.message : String(e)}` });
      }
      // … and write a project file into it. mkdir succeeds for a folder that exists whatever its permissions: a folder the
      // server cannot write to was accepted here, and every save failed — after the restart that activated the setting.
      const probe = join(next, `.aidc-studio-write-test-${randomUUID()}`);
      try {
        await writeFile(probe, '');
      } catch (e) {
        return reply.code(400).send({ error: `cannot write to the folder: ${e instanceof Error ? e.message : String(e)}` });
      }
      await rm(probe, { force: true }).catch(() => undefined);
      await mkdir(dirname(overrideFile), { recursive: true });
      await writeFileAtomically(overrideFile, JSON.stringify({ dataDir: next, updatedAt: new Date().toISOString() }, null, 2), 0o600);
      // the env keeps precedence while it is set — the desktop shell unsets its fallback at restart; container
      // deployments pin the folder via env on purpose and get an explicit flag instead of a silent no-op
      return { ok: true, dataDir: next, restartRequired: true, envPrecedence: process.env.AIDC_DATA_DIR !== undefined };
    } finally {
      unlock();
    }
  });
}
