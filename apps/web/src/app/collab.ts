// Client side of minimal collaboration (stream T8, DECISIONS-v2 #12, DECISIONS-v2-2 §C, r2-platform.md §4):
// advisory edit lock (acquire on first edit, heartbeat 40 s, poll 15 s, release on pagehide), read-only mode while
// someone else holds the lock, save conflicts (412 / 423 → conflict-copy version + reload head), version API,
// assistant API, deep links (#/p/<id>/<page>?hall=… and ?project=&page=&hall=).
import { create } from 'zustand';
import type { McpSettingsView, McpSnapshot } from '../../../server/src/mcpSnapshot.ts';
import type { Project, ProjectLock, ProjectVersion, VersionDiff } from '@aidc/core';
import { storeHooks, useApp, type PageId } from '../store/appStore.ts';
import { t } from '../i18n/index.ts';
import { api } from './api.ts';
import { settleProjectDraft } from './projectDrafts.ts';
import { commonHeaders, session, setDisplayName as persistDisplayName, setLockToken, setSharedSecret } from './session.ts';

/** Heartbeat interval while holding the lock (DECISIONS-v2-2 §C: 40 s). */
export const LOCK_HEARTBEAT_MS = 40_000;
/** Poll interval for the lock state while not holding it (r2-platform.md §4.4: 15 s, estimate). */
export const LOCK_POLL_MS = 15_000;
/** Autosave coalescing window shown in the versions drawer (server: AUTOSAVE_COALESCE_MS). */
export const AUTOSAVE_COALESCE_MIN = 10;

export const PAGE_IDS: PageId[] = ['overview', 'workload', 'architecture', 'site', 'layout', 'power', 'network', 'cooling', 'simulation', 'comparison', 'cost', 'schedule', 'drawings', 'docs', 'catalog'];
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

// ─────────── HTTP helpers (status-aware, never throw on 4xx) ───────────

export interface HttpResult<T> {
  status: number;
  body: T;
}

async function http<T>(path: string, init: RequestInit = {}, timeoutMs = 15_000, retried = false): Promise<HttpResult<T>> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onExternalAbort = () => ctrl.abort();
  if (init.signal) {
    if (init.signal.aborted) ctrl.abort();
    else init.signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  // the secret this request goes out with — read before the fetch, so that a secret another request obtains meanwhile is seen as new
  const sentSecret = session.secret;
  try {
    const res = await fetch(path, {
      ...init,
      signal: ctrl.signal,
      headers: { ...commonHeaders(), ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
    });
    if (res.status === 401 && !retried) {
      // once one of several parallel 401s has obtained the secret, the others retry with it without asking again
      if (session.secret && session.secret !== sentSecret) {
        clearTimeout(timer);
        return http<T>(path, init, timeoutMs, true);
      }
      if (session.requestSecret) {
        const secret = session.requestSecret();
        // only retry when the prompt produced a secret this request did not already send (a refused one is not retried in a loop)
        if (secret && secret !== sentSecret) {
          setSharedSecret(secret);
          clearTimeout(timer);
          return http<T>(path, init, timeoutMs, true);
        }
      }
    }
    const text = await res.text();
    let body: unknown = text;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON */
    }
    return { status: res.status, body: body as T };
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', onExternalAbort);
  }
}

const enc = encodeURIComponent;

export interface StoredVersion extends ProjectVersion {
  kind: 'autosave' | 'manual' | 'pre-restore' | 'pre-force-release' | 'pre-reset' | 'conflict-copy';
  sha256: string;
  bytes: number;
}

export interface DiffResponse {
  from: string;
  to: string;
  diff: VersionDiff;
  kpisFrom: Record<string, number>;
  kpisTo: Record<string, number>;
  byCategory: { category: string; added: number; removed: number; moved: number; changed: number }[];
  changedFields: Record<string, string[]>;
}

export interface LlmSettingsView {
  baseUrl: string | null;
  host: string;
  locality: 'loopback' | 'lan' | 'remote' | 'invalid';
  model: string | null;
  connectionId: string | null;
  hasApiKey: boolean;
  source: { baseUrl: string; model: string; apiKey: string };
}

export interface LlmStatus extends LlmSettingsView {
  configured: boolean;
  available: boolean;
  models: { id: string; maxModelLen?: number }[];
  maxModelLen: number | null;
  error?: string;
}

export interface LlmSettingsPatch {
  expectedConnectionId: string | null;
  baseUrl?: string | null;
  model?: string | null;
  apiKey?: string | null;
}

export const collabApi = {
  getLock: (id: string) => http<{ lock: ProjectLock | null; ttlSec: number; heartbeatSec: number }>(`/api/projects/${enc(id)}/lock`, {}, 5000),
  acquireLock: (id: string, body: { holder: string; clientId: string; token?: string; force?: boolean }) =>
    http<{ lock: ProjectLock; token?: string; forced?: boolean; previousHolder?: string; error?: string }>(`/api/projects/${enc(id)}/lock`, { method: 'POST', body: JSON.stringify(body) }, 8000),
  releaseLock: (id: string, token: string) => http<unknown>(`/api/projects/${enc(id)}/lock`, { method: 'DELETE', headers: { 'x-aidc-lock': token } }, 5000),
  listVersions: (id: string) => http<StoredVersion[]>(`/api/projects/${enc(id)}/versions`),
  saveVersion: (id: string, body: { note?: string; savedBy?: string; kind?: 'manual' | 'conflict-copy'; project?: Project }) =>
    http<StoredVersion>(`/api/projects/${enc(id)}/versions`, { method: 'POST', body: JSON.stringify(body) }, 30_000),
  getVersion: (id: string, vid: string) => http<Project>(`/api/projects/${enc(id)}/versions/${enc(vid)}`),
  restoreVersion: (id: string, vid: string) =>
    http<{ project: Project; preRestore: StoredVersion | null; error?: string; lock?: ProjectLock }>(`/api/projects/${enc(id)}/versions/${enc(vid)}/restore`, {
      method: 'POST',
      body: JSON.stringify({ savedBy: session.displayName ?? undefined }),
      headers: session.lockTokens[id] ? { 'x-aidc-lock': session.lockTokens[id] } : {},
    }, 30_000),
  diff: (id: string, from: string, to: string) => http<DiffResponse & { error?: string }>(`/api/projects/${enc(id)}/diff?from=${enc(from)}&to=${enc(to)}`, {}, 60_000),
  mcpStatus: () => http<McpSettingsView>('/api/mcp', {}, 5000),
  shareMcp: (snapshot: McpSnapshot, persistent: boolean) => http<McpSettingsView>('/api/mcp', { method: 'PUT', body: JSON.stringify({ snapshot, persistent }) }),
  stopMcp: (id: string) => http<McpSettingsView>('/api/mcp/' + enc(id), { method: 'DELETE' }),
  llmStatus: () => http<LlmStatus>('/api/llm/status', {}, 6000),
  localOllama: () => http<{ baseUrl: string; models: { id: string }[]; error?: string }>('/api/llm/ollama', {}, 7000),
  llmSettings: () => http<LlmSettingsView>('/api/llm/settings', {}, 5000),
  saveLlmSettings: (patch: LlmSettingsPatch) =>
    http<LlmSettingsView & { error?: string }>('/api/llm/settings', { method: 'PUT', body: JSON.stringify(patch) }, 5000),
  testLlmSettings: (patch: LlmSettingsPatch) =>
    http<{ model: string; error?: string }>('/api/llm/test', { method: 'POST', body: JSON.stringify(patch) }, 65_000),
};

// ─────────── lock + session store ───────────

interface CollabState {
  displayName: string | null;
  namePromptOpen: boolean;
  lock: ProjectLock | null;
  /** this browser holds `lock` */
  mine: boolean;
  versionsOpen: boolean;
  setDisplayName(name: string | null): void;
  setNamePromptOpen(v: boolean): void;
  setVersionsOpen(v: boolean): void;
  refreshLock(): Promise<void>;
  /** `handleLoss` false: finding the lock this tab held in another's hands is left to the caller (handleSaveConflict does it once). */
  acquire(force?: boolean, options?: { handleLoss?: boolean }): Promise<boolean>;
  release(): Promise<boolean>;
}

/** A lock request that fails before it is answered is asked again: this many times, waiting one step longer each time (see acquire). */
export const LOCK_ACQUIRE_RETRY = { attempts: 5, delayMs: 2_000 };

const inFlightAcquires = new Map<string, { seq: number; promise: Promise<boolean> }>();
/** Bumped whenever this tab acquires / releases a project lock so an in-flight GET /lock cannot overwrite a newer local answer. */
const lockEpoch = new Map<string, number>();
const latestAcquireSeq = new Map<string, number>();
let nextAcquireSeq = 0;
let desktopClosing = false;

function publish(lock: ProjectLock | null, mine: boolean) {
  useCollab.setState({ lock, mine });
  useApp.getState().setProjectLock(lock);
}

export const useCollab = create<CollabState>((set, get) => ({
  displayName: session.displayName,
  namePromptOpen: false,
  lock: null,
  mine: false,
  versionsOpen: false,
  setDisplayName(name) {
    persistDisplayName(name);
    set({ displayName: session.displayName, namePromptOpen: false });
    if (get().mine) void get().acquire();
  },
  setNamePromptOpen(v) {
    set({ namePromptOpen: v });
  },
  setVersionsOpen(v) {
    set({ versionsOpen: v });
  },
  async refreshLock() {
    const app = useApp.getState();
    if (!app.serverOnline) return publish(null, false);
    const id = app.project.id;
    const epochAtStart = lockEpoch.get(id) ?? 0;
    try {
      const r = await collabApi.getLock(id);
      if (useApp.getState().project.id !== id || r.status !== 200) return;
      // A concurrent acquire()/release() (or project switch) changed the lock state while this GET was in flight: its answer is stale.
      if ((lockEpoch.get(id) ?? 0) !== epochAtStart || inFlightAcquires.has(id)) return;
      const lock = r.body.lock;
      const hasToken = !!session.lockTokens[id];
      const mine = !!lock && get().mine && hasToken;
      if (!lock && hasToken) setLockToken(id, null);
      publish(lock, mine);
      if (lock && !mine && hasToken) {
        // Tab reload / duplicated session carrying a stored token: verify ownership once so the holder is not locked out of their own project.
        void get().acquire();
      }
    } catch {
      /* keep the previous state */
    }
  },
  async acquire(force = false, options = {}) {
    if (desktopClosing) return false;
    const app = useApp.getState();
    if (!app.serverOnline) return true;
    const id = app.project.id;
    const active = inFlightAcquires.get(id);
    if (active && !force) return active.promise;
    const seq = ++nextAcquireSeq;
    latestAcquireSeq.set(id, seq);
    lockEpoch.set(id, (lockEpoch.get(id) ?? 0) + 1);
    const pending = (async () => {
      try {
        let r: Awaited<ReturnType<typeof collabApi.acquireLock>>;
        for (let attempt = 0; ; attempt++) {
          try {
            r = await collabApi.acquireLock(id, { holder: session.displayName ?? t('shell.collab.guest'), clientId: session.clientId, token: session.lockTokens[id], force });
            break;
          } catch (error) {
            // Asked again only when the request timed out in this page — the page was busy for longer than the request's
            // 8 s, and the answer may have been lost after the server granted the lock. Whether it did is not known: it may
            // have, and then holds the lock for this tab for its TTL with no token here to save with, so the answer is not
            // "no lock": ask again. The server answers a client that holds the lock with that lock and its token (locks.ts),
            // so asking again is safe whoever holds it.
            // For any other failure — the server cannot be reached — the request is not asked again here: a save waits on
            // this, and measured, six tries with their waits held every save and every switch of project for 30 s. If the
            // lock was granted all the same, this tab's next save is refused with 423 by its own lock, and that asks again.
            const app = useApp.getState();
            const lostAnswer = (error as { name?: string } | null)?.name === 'AbortError';
            if (!lostAnswer || attempt >= LOCK_ACQUIRE_RETRY.attempts || app.project.id !== id || !app.serverOnline || latestAcquireSeq.get(id) !== seq) return false;
            await new Promise((resolve) => setTimeout(resolve, LOCK_ACQUIRE_RETRY.delayMs * (attempt + 1)));
          }
        }
        if (useApp.getState().project.id !== id) {
          // Project switched while lock acquisition was in flight — release any newly granted server lock instead of orphaning it for 120s.
          if (r.status === 200 && r.body.token) void collabApi.releaseLock(id, r.body.token).catch(() => undefined);
          return false;
        }
        if (latestAcquireSeq.get(id) !== seq) {
          // Superseded by a newer acquisition (e.g. force-acquire) for the same project — ignore stale 423/200 so it cannot clobber the newer lock.
          return false;
        }
        if (r.status === 200 && r.body.token) {
          setLockToken(id, r.body.token);
          publish(r.body.lock, true);
          return true;
        }
        if (r.status === 423) {
          const wasMine = get().mine;
          setLockToken(id, null);
          publish(r.body.lock, false);
          if (wasMine && options.handleLoss !== false) await onLockLost(r.body.lock);
          return false;
        }
        return false;
      } catch {
        return false;
      } finally {
        if (inFlightAcquires.get(id)?.seq === seq) inFlightAcquires.delete(id);
      }
    })();
    inFlightAcquires.set(id, { seq, promise: pending });
    session.lockAcquisitions[id] = pending;
    void pending.finally(() => { if (session.lockAcquisitions[id] === pending) delete session.lockAcquisitions[id]; });
    return pending;
  },
  async release(): Promise<boolean> {
    const app = useApp.getState();
    const id = app.project.id;
    const token = session.lockTokens[id];
    if (!token) return false;
    lockEpoch.set(id, (lockEpoch.get(id) ?? 0) + 1);
    if (app.dirty) {
      await app.save();
      const after = useApp.getState();
      if (after.project.id !== id || after.dirty) return false;
    }
    if (session.lockTokens[id] !== token) return false;
    const released = await collabApi.releaseLock(id, token).catch(() => null);
    if (released?.status !== 204 || session.lockTokens[id] !== token) return false;
    setLockToken(id, null);
    if (useApp.getState().project.id === id) publish(null, false);
    return true;
  },
}));

async function saveConflictCopy(p: Project): Promise<boolean> {
  const r = await collabApi.saveVersion(p.id, { kind: 'conflict-copy', project: p, savedBy: session.displayName ?? undefined }).catch((e: Error) => ({ status: 0, body: { error: e.message } as unknown as StoredVersion }));
  if (r.status !== 201) {
    useApp.getState().notify(t('shell.collab.conflictFailed', { message: String((r.body as unknown as { error?: string })?.error ?? r.status) }), 'error');
    return false;
  }
  return true;
}

/** How the loading of a head ended: in place; not tried in place, something else being shown by then — another project, or a newer edit of this one; or failed, the head not being fetchable (the local copy stays). */
type HeadLoading = 'loaded' | 'superseded' | 'failed';

/** Loads the head of `project` in its place, when it is still what is shown. */
async function reloadHead(project: Project): Promise<HeadLoading> {
  try {
    const head = await api.getProject(project.id);
    if (useApp.getState().project !== project) return 'superseded';
    useApp.getState().replaceProject(head);
    return 'loaded';
  } catch {
    return 'failed'; // stay on the local copy
  }
}

/**
 * Saves `project` as a conflict copy and loads the head in its place. The browser draft of `savedAttempt` is let go only
 * once the copy is on the server and the head is in place, or something else is shown: with the draft let go and the head
 * not loaded, the edit was in neither, and nothing said so (the message went on to say the server copy was loaded).
 */
async function copyAndLoadHead(project: Project, savedAttempt?: string): Promise<{ copied: boolean; loaded: boolean }> {
  if (!(await saveConflictCopy(project))) return { copied: false, loaded: false };
  const loading = await reloadHead(project);
  // The draft is the copy's now, once the head is in place or something else is shown; kept while the head is not in place.
  if (loading !== 'failed') await settleProjectDraft(project.id, savedAttempt);
  if (loading === 'failed') useApp.getState().notify(t('shell.collab.reloadFailed'), 'error');
  // Superseded by a newer edit of this project, the head was not loaded; by another project, that is not this one to load.
  return { copied: true, loaded: loading === 'loaded' || (loading === 'superseded' && useApp.getState().project.id !== project.id) };
}

async function onLockLost(lock: ProjectLock | null) {
  const app = useApp.getState();
  if (app.dirty) await copyAndLoadHead(app.project, app.saveOrigin.savedAttempt);
  else await reloadHead(app.project);
  useApp.getState().notify(t('shell.collab.lockLost', { name: lock?.holder ?? '?' }), 'error');
}

let conflictBusy = false;
/** A refusal that came in while one was being handled: handled when that one is done. */
let conflictWaiting: { status: '412' | '423'; p: Project; attempt?: string; changed?: boolean } | null = null;

/**
 * What becomes of a save the server refused: 412, another save moved the base revision; 423, another person holds the edit
 * lock. `p` is the snapshot that was sent; `changed` whether it carried anything that was not on the server.
 */
async function handleSaveConflict(status: '412' | '423', p: Project, attempt?: string, changed?: boolean) {
  if (conflictBusy) {
    // Two saves of this project were in flight and both were refused. Dropped, the edits of the second reached no conflict
    // copy and nothing was reloaded. It is handled when the first is done, for the edits as they are by then.
    conflictWaiting = { status, p, attempt, changed };
    return;
  }
  conflictBusy = true;
  try {
    const open = useApp.getState();
    // The edits as they are now, while this is still the open project: a save in flight carries a snapshot older than the
    // edits made after it went. For another project the snapshot is what there is, and nothing of it is shown here.
    const current = open.project.id === p.id ? open.project : p;
    const shown = (): boolean => useApp.getState().project.id === current.id;
    // Whether there is anything of this project to copy. Not when it is the open project with nothing unsaved: the refusal of
    // a save that changed nothing (a clean project saved by hand), or a refusal handled already, by the handling of another.
    const unsaved = open.project.id !== p.id || (changed !== false && open.dirty);
    if (status === '423' && shown() && open.serverOnline) {
      // Whether the lock that refused this save is this tab's own — its token lost: session storage cleared, a duplicated
      // tab, an acquisition whose answer never arrived. The server gives a client its own lock back; another person's lock
      // answers 423 again, and that takes the conflict path below. Refused by its own lock, the edit is not a conflict.
      // The lock being another person's now is seen to below, once: not here by acquire() as well, with a copy of the
      // snapshot among it.
      if (await useCollab.getState().acquire(false, { handleLoss: false })) {
        // Saved again once this save has finished failing: a save started from inside it would wait on it.
        setTimeout(() => { void useApp.getState().save(); }, 0);
        return;
      }
    }
    const { copied, loaded } = unsaved ? await copyAndLoadHead(current, attempt) : { copied: false, loaded: false };
    if (status === '423') setLockToken(current.id, null);
    if (shown()) await useCollab.getState().refreshLock();
    // Said of the open project: that the lock is another's, or that the edits were copied and the head loaded. Of another
    // project, that its edits were copied. (A copy that could not be made, or a head that could not be loaded, said so.)
    if (status === '423' && shown()) useApp.getState().notify(t('shell.collab.lockLost', { name: useCollab.getState().lock?.holder ?? '?' }), 'error');
    else if (copied && loaded) useApp.getState().notify(t('shell.collab.conflict'), 'error');
  } finally {
    conflictBusy = false;
    if (conflictWaiting) {
      const again = conflictWaiting;
      conflictWaiting = null;
      void handleSaveConflict(again.status, again.p, again.attempt, again.changed);
    }
  }
}

// ─────────── deep links ───────────

export interface DeepLink {
  projectId?: string;
  invalidProjectId?: boolean;
  page?: PageId;
  hall?: string;
}

export function parseDeepLink(loc: { hash: string; search: string } = window.location): DeepLink {
  const out: DeepLink = {};
  const m = /^#\/p\/([^/?#]+)(?:\/([a-z]+))?(?:\?(.*))?$/.exec(loc.hash);
  const q = new URLSearchParams(m ? m[3] ?? '' : '');
  const qs = new URLSearchParams(loc.search);
  let id = qs.get('project') ?? undefined;
  if (m) {
    try { id = decodeURIComponent(m[1]); } catch { id = ''; }
  }
  const page = (m ? m[2] : undefined) ?? qs.get('page') ?? undefined;
  const hall = q.get('hall') ?? qs.get('hall') ?? undefined;
  if (id && ID_RE.test(id) && !id.includes('..')) out.projectId = id;
  else if (id !== undefined) out.invalidProjectId = true;
  if (page && PAGE_IDS.includes(page as PageId)) out.page = page as PageId;
  if (hall && ID_RE.test(hall)) out.hall = hall;
  return out;
}

/** Shareable hash-route link (works with the Fastify SPA fallback and a static build). */
export function deepLinkUrl(projectId: string, page: PageId, hallId?: string): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#/p/${enc(projectId)}/${page}${hallId ? `?hall=${enc(hallId)}` : ''}`;
}

const initialLink: DeepLink = typeof window !== 'undefined' ? parseDeepLink() : {};

function applyDeepLinkAfterInit() {
  if (!initialLink.projectId && !initialLink.page && !initialLink.hall) return;
  let applied = false;
  const apply = () => {
    const s = useApp.getState();
    if(applied || s.bootStatus !== 'ready') return;
    applied = true;
    if (initialLink.projectId && (s.atHome || s.project.id !== initialLink.projectId)) return;
    const powerTab=new URLSearchParams(window.location.search).get('powerTab')??(window.location.hash.split('?')[1]?new URLSearchParams(window.location.hash.split('?')[1]).get('powerTab'):null);
    if (initialLink.page==='power'&&powerTab==='energy'){s.setPage('simulation');void import('./simulationNav.ts').then(m=>m.openSimulation('energy'));}
    else if (initialLink.page) s.setPage(initialLink.page);
    if (initialLink.hall && s.project.halls.some(h => h.id === initialLink.hall)) s.setHall(initialLink.hall);
  };
  const unsubscribe = useApp.subscribe(() => {apply(); if(applied) unsubscribe();});
  apply();
  if(applied) unsubscribe();
}

// ─────────── lifecycle ───────────

declare global {
  interface Window {
    aidcReleaseProjectLock?: () => Promise<boolean>;
  }
}

let started = false;
/** Wire store hooks, timers and listeners once (called from the topbar component). */
export function startCollab(): void {
  if (started) return;
  started = true;

  session.requestSecret = () => window.prompt(t('shell.collab.secretPrompt'))?.trim() || null;

  storeHooks.isReadOnly = () => {
    const app = useApp.getState();
    if (!app.serverOnline || app.saveOrigin.pendingCreation) return false;
    const c = useCollab.getState();
    return !!c.lock && !c.mine;
  };

  storeHooks.beforeEdit = () => {
    if (desktopClosing) return false;
    const app = useApp.getState();
    if (!app.serverOnline || app.saveOrigin.pendingCreation) return true;
    const c = useCollab.getState();
    if (c.lock && !c.mine) {
      app.notify(t('shell.collab.readOnlyBlocked', { name: c.lock.holder }), 'error');
      return false;
    }
    if (!c.mine) void c.acquire();
    return true;
  };

  storeHooks.onSaveError = (e, p, attempt, changed) => {
    // backlog T3 (5): the server refuses to overwrite an existing project without the base revision (If-Match) — say so, stay online
    if (/^428\b/.test(e.message)) {
      useApp.getState().notify(t('project.toast.revisionRequired', { name: p.name }), 'error');
      return true;
    }
    const m = /^(412|423)\b/.exec(e.message);
    if (!m) return false;
    void handleSaveConflict(m[1] as '412' | '423', p, attempt, changed);
    return true;
  };

  let lastProject = useApp.getState().project.id;
  let lastOnline = useApp.getState().serverOnline;
  useApp.subscribe((s) => {
    if (s.project.id !== lastProject) {
      const prev = lastProject;
      lastProject = s.project.id;
      lockEpoch.set(prev, (lockEpoch.get(prev) ?? 0) + 1);
      lockEpoch.set(lastProject, (lockEpoch.get(lastProject) ?? 0) + 1);
      const token = session.lockTokens[prev];
      if (token && s.serverOnline) void collabApi.releaseLock(prev, token).catch(() => undefined);
      setLockToken(prev, null);
      publish(null, false);
      void useCollab.getState().refreshLock();
    }
    if (s.serverOnline !== lastOnline) {
      lastOnline = s.serverOnline;
      if (s.serverOnline) {
        void useCollab.getState().refreshLock();
        // no name prompt here: the display name is an opt-in label (badge click in the top bar opens it) —
        // solo / desktop users would only ever label their own locks and versions
      } else publish(null, false);
    }
  });

  setInterval(() => {
    const c = useCollab.getState();
    if (useApp.getState().serverOnline && !c.mine && document.visibilityState !== 'hidden') void c.refreshLock();
  }, LOCK_POLL_MS);
  setInterval(() => {
    const c = useCollab.getState();
    if (c.mine && useApp.getState().serverOnline) void c.acquire();
  }, LOCK_HEARTBEAT_MS);

  // The desktop shell waits for the release before stopping its local server.
  window.aidcReleaseProjectLock = async () => {
    desktopClosing = true;
    await session.lockAcquisitions[useApp.getState().project.id];
    return useCollab.getState().release();
  };

  window.addEventListener('pagehide', () => {
    const s = useApp.getState();
    const token = session.lockTokens[s.project.id];
    if (!token || !s.serverOnline) return;
    // polish v2 2차 (QA collab #10): token and shared secret travel in the text/plain JSON body, never in the URL (server logs record URLs)
    const url = `/api/projects/${enc(s.project.id)}/lock/release`;
    navigator.sendBeacon?.(url, new Blob([JSON.stringify({ token, ...(session.secret ? { secret: session.secret } : {}) })], { type: 'text/plain' }));
    setLockToken(s.project.id, null);
    useCollab.setState({ lock: null, mine: false });
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && useApp.getState().serverOnline) void useCollab.getState().refreshLock();
  });

  if (useApp.getState().serverOnline) {
    void useCollab.getState().refreshLock();
  }
  applyDeepLinkAfterInit();
}
