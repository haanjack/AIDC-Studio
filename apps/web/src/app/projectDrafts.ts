import { copyProjectName, projectIdFor, type Project } from '@aidc/core';
import type { ProjectListItem } from './api.ts';

export interface ProjectDraft {
  savedAttempt: string;
  project: Project;
  baseRevision: string | null;
  pendingCreation?: true;
  saveReceipts?: readonly string[];
}

interface DraftWriteOptions {
  previousAttempt?: string;
  pendingCreation?: boolean;
  recoveryLabel: string;
  saveReceipts?: readonly string[];
}

interface ProjectDraftInfo extends ProjectListItem {
  savedAttempt: string;
  baseRevision: string | null;
  pendingCreation?: true;
}

interface OfflineProjectInfo extends ProjectListItem {
  projectId: string;
}

export type BrowserProjectKind = 'copy' | 'draft' | 'offline';
export interface BrowserProjectSummary extends ProjectListItem {
  kind: BrowserProjectKind;
  savedAttempt?: string;
}

export function localProjectOptions(entries: readonly BrowserProjectSummary[], online: boolean): BrowserProjectSummary[] {
  const items = new Map<string, BrowserProjectSummary>();
  for (const entry of entries) {
    if (online && entry.kind !== 'copy') continue;
    if (entry.kind !== 'offline' || !items.has(entry.id)) items.set(entry.id, entry);
  }
  return [...items.values()];
}

export const PROJECT_DRAFT_PREFIX = 'aidc:projectDraft:';
export const PROJECT_DRAFT_CHANGE = 'aidc:projectDraftChanged';
const LEGACY_CACHE_KEY = 'aidc:project';
const OFFLINE_PREFIX = 'aidc:offlineProject:';
const DRAFTS = 'drafts';
const SUMMARIES = 'summaries';
const CACHE = 'cache';
const LAST_SAVED = 'last';
const key = (id: string) => PROJECT_DRAFT_PREFIX + id;
const offlineKey = (id: string) => OFFLINE_PREFIX + id;
export const newSaveAttempt = () => globalThis.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random();

let connection: Promise<IDBDatabase | undefined> | undefined;

function database(): Promise<IDBDatabase | undefined> {
  connection ??= new Promise(resolve => {
    if (typeof indexedDB === 'undefined') { resolve(undefined); return; }
    try {
      const request = indexedDB.open('aidc-projects', 1);
      let blocked = false;
      request.onupgradeneeded = () => {
        request.result.createObjectStore(DRAFTS);
        request.result.createObjectStore(SUMMARIES, { keyPath: 'id' });
        request.result.createObjectStore(CACHE);
      };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = () => { db.close(); connection = undefined; };
        db.onclose = () => { connection = undefined; };
        resolve(db);
      };
      request.onerror = () => { connection = undefined; resolve(undefined); };
      request.onblocked = () => { blocked = true; connection = undefined; resolve(undefined); };
    } catch { connection = undefined; resolve(undefined); }
  });
  return connection;
}

function requestValue<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function commit(transaction: IDBTransaction, write: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    try { write(); } catch (error) { transaction.abort(); reject(error); }
  });
}

function draftInfo(draft: ProjectDraft): ProjectDraftInfo {
  const { project, savedAttempt, baseRevision, pendingCreation } = draft;
  return { id: project.id, name: project.name, updatedAt: project.updatedAt, halls: project.halls.length,
    savedAttempt, baseRevision, pendingCreation };
}

function storeDraft(transaction: IDBTransaction, draft: ProjectDraft, migrate = false) {
  const records = transaction.objectStore(DRAFTS);
  if (migrate) records.add(draft, draft.project.id);
  else records.put(draft, draft.project.id);
  transaction.objectStore(SUMMARIES).put(draftInfo(draft));
}

function localValue(name: string): string | null {
  try { return localStorage.getItem(name); } catch { return null; }
}

function legacyDraft(id: string) {
  const raw = localValue(key(id));
  if (raw === null) return;
  try {
    const draft = JSON.parse(raw) as ProjectDraft | null;
    if (draft?.project?.id === id && draft.project.schemaVersion === 1 && Array.isArray(draft.project.halls)
      && typeof draft.savedAttempt === 'string' && (draft.baseRevision === null || typeof draft.baseRevision === 'string')) return { raw, draft };
  } catch { /* unreadable legacy value */ }
}

function clearLegacy(name: string, raw: string | null) {
  if (raw === null) return;
  try { if (localStorage.getItem(name) === raw) localStorage.removeItem(name); } catch { /* keep the recoverable copy */ }
}

function notifyCopiesChanged() {
  try { localStorage.setItem(PROJECT_DRAFT_CHANGE, newSaveAttempt()); } catch { /* a tab also refreshes its list when focused */ }
}

export async function readProjectDraft(id: string): Promise<ProjectDraft | undefined> {
  const db = await database();
  if (db) {
    const read = () => requestValue<ProjectDraft | undefined>(db.transaction(DRAFTS).objectStore(DRAFTS).get(id));
    try {
      const current = await read();
      if (current) return current;
      const legacy = legacyDraft(id);
      if (!legacy) return;
      const transaction = db.transaction([DRAFTS, SUMMARIES], 'readwrite');
      try {
        await commit(transaction, () => storeDraft(transaction, legacy.draft, true));
        clearLegacy(key(id), legacy.raw);
        return legacy.draft;
      } catch { return await read() ?? legacy.draft; }
    } catch { /* recover from legacy storage when available */ }
  }
  return legacyDraft(id)?.draft;
}

export async function readProjectDraftInfo(id: string): Promise<ProjectDraftInfo | undefined> {
  const db = await database();
  if (db) {
    try {
      const info = await requestValue<ProjectDraftInfo | undefined>(db.transaction(SUMMARIES).objectStore(SUMMARIES).get(id));
      if (info) return info;
    } catch { /* recover from legacy storage when available */ }
  }
  const legacy = legacyDraft(id);
  return legacy && draftInfo(legacy.draft);
}

export async function listBrowserProjects(): Promise<BrowserProjectSummary[]> {
  // Keep the list responsive when a project contains large assets.
  const summaries = new Map<string, ProjectDraftInfo | OfflineProjectInfo>();
  const db = await database();
  if (db) {
    try {
      const stored = await requestValue<(ProjectDraftInfo | OfflineProjectInfo)[]>(db.transaction(SUMMARIES).objectStore(SUMMARIES).getAll());
      for (const info of stored) summaries.set(info.id, info);
    } catch { /* legacy copies can still be listed */ }
  }
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const name = localStorage.key(index);
      if (name?.startsWith(PROJECT_DRAFT_PREFIX)) {
        const id = name.slice(PROJECT_DRAFT_PREFIX.length);
        if (summaries.has(id)) continue;
        const legacy = legacyDraft(id);
        if (legacy) summaries.set(id, draftInfo(legacy.draft));
      } else if (name?.startsWith(OFFLINE_PREFIX) && !summaries.has(name)) {
        const project = legacyCachedProject(name);
        if (project) summaries.set(name, offlineInfo(project));
      }
    }
  } catch { /* browser storage is unavailable */ }
  return [...summaries.values()].map(info => {
    const { id, name, updatedAt, halls } = info;
    return 'projectId' in info ? { id: info.projectId, name, updatedAt, halls, kind: 'offline' }
      : { id, name, updatedAt, halls, savedAttempt: info.savedAttempt, kind: info.pendingCreation ? 'copy' : 'draft' };
  });
}

export async function listBrowserCopies(): Promise<ProjectListItem[]> {
  return (await listBrowserProjects()).filter(info => info.kind === 'copy').map(({ id, name, updatedAt, halls }) => ({ id, name, updatedAt, halls }));
}

function recoveryCopy(original: Project, label: string): ProjectDraft {
  const now = new Date().toISOString();
  const project = { ...original, id: projectIdFor('recovery'), name: copyProjectName(original.name, [], label), createdAt: now, updatedAt: now };
  return { project, baseRevision: null, pendingCreation: true, savedAttempt: newSaveAttempt() };
}

export async function recoverProjectDraft(project: Project, savedAttempt: string | undefined, recoveryLabel: string): Promise<ProjectDraft | undefined> {
  const copy = recoveryCopy(project, recoveryLabel).project;
  const stored = await writeProjectDraft(copy, null, { pendingCreation: true, recoveryLabel });
  if (!stored) return;
  await settleProjectDraft(project.id, savedAttempt);
  return stored.draft;
}

export async function writeProjectDraft(project: Project, baseRevision: string | null, options: DraftWriteOptions) {
  const { previousAttempt, pendingCreation, recoveryLabel, saveReceipts } = options;
  const draft: ProjectDraft = { savedAttempt: newSaveAttempt(), project, baseRevision,
    ...(pendingCreation ? { pendingCreation: true } : {}), ...(saveReceipts?.length ? { saveReceipts } : {}),
  };
  const db = await database();
  const preserve = (previous?: ProjectDraft) => {
    if (!previous || previous.savedAttempt === previousAttempt) return;
    return recoveryCopy(previous.project, recoveryLabel);
  };
  try {
    const legacy = legacyDraft(project.id);
    if (db) {
      const transaction = db.transaction([DRAFTS, SUMMARIES], 'readwrite');
      const save = (previous?: ProjectDraft) => {
        try {
          const recovery = preserve(previous);
          if (recovery) storeDraft(transaction, recovery, true);
          storeDraft(transaction, draft);
        } catch { transaction.abort(); }
      };
      await commit(transaction, () => {
        const request = transaction.objectStore(SUMMARIES).get(project.id);
        request.onsuccess = () => {
          const info = request.result as ProjectDraftInfo | undefined;
          if (!info || info.savedAttempt === previousAttempt) { save(info ? undefined : legacy?.draft); return; }
          const previous = transaction.objectStore(DRAFTS).get(project.id);
          previous.onsuccess = () => save(previous.result);
        };
      });
      if (legacy) clearLegacy(key(project.id), legacy.raw);
    } else {
      const recovery = preserve(legacy?.draft);
      if (recovery) localStorage.setItem(key(recovery.project.id), JSON.stringify(recovery));
      localStorage.setItem(key(project.id), JSON.stringify(draft));
    }
    notifyCopiesChanged();
    return { draft };
  } catch { return undefined; }
}

/** Retire the saved attempt or atomically advance the base of a newer edit from this tab. */
export async function settleProjectDraft(id: string, savedAttempt?: string, next?: { project: Project; baseRevision: string }): Promise<string | undefined> {
  if (!savedAttempt) return;
  const nextDraft: ProjectDraft | undefined = next && { ...next, savedAttempt: newSaveAttempt() };
  const db = await database();
  try {
    if (db) {
      const transaction = db.transaction([DRAFTS, SUMMARIES], 'readwrite');
      const records = transaction.objectStore(DRAFTS);
      const summaries = transaction.objectStore(SUMMARIES);
      let hasIndexedDraft = false;
      let matched = false;
      await commit(transaction, () => {
        const request = summaries.get(id);
        request.onsuccess = () => {
          const current = request.result as ProjectDraftInfo | undefined;
          hasIndexedDraft = !!current;
          if (current?.savedAttempt !== savedAttempt) return;
          try {
            if (nextDraft) storeDraft(transaction, nextDraft);
            else { records.delete(id); summaries.delete(id); }
            matched = true;
          } catch { transaction.abort(); }
        };
      });
      if (matched) notifyCopiesChanged();
      if (hasIndexedDraft) return matched ? nextDraft?.savedAttempt : undefined;
    }
    const legacy = legacyDraft(id);
    if (!legacy || legacy.draft.savedAttempt !== savedAttempt) return;
    if (nextDraft) localStorage.setItem(key(id), JSON.stringify(nextDraft));
    else clearLegacy(key(id), legacy.raw);
    notifyCopiesChanged();
    return nextDraft?.savedAttempt;
  } catch { /* keep the recoverable copy if the transaction fails */ }
}

function legacyCachedProject(name: string): Project | null {
  try { return JSON.parse(localValue(name) ?? 'null') as Project | null; }
  catch { return null; }
}

function offlineInfo(project: Project): OfflineProjectInfo {
  return { id: offlineKey(project.id), projectId: project.id, name: project.name, updatedAt: project.updatedAt, halls: project.halls.length };
}

type LastCached = Project | { pinnedId: string };

export async function readOfflineProject(id: string): Promise<Project | null> {
  const db = await database();
  if (db) {
    try {
      const project = await requestValue<Project | undefined>(db.transaction(CACHE).objectStore(CACHE).get(offlineKey(id)));
      if (project) return project;
    } catch { /* recover from the legacy cache */ }
  }
  return legacyCachedProject(offlineKey(id));
}

export async function readCachedProject(id?: string): Promise<Project | null> {
  if (id) {
    const pinned = await readOfflineProject(id);
    if (pinned) return pinned;
  }
  const db = await database();
  if (db) {
    try {
      const cached = await requestValue<LastCached | undefined>(db.transaction(CACHE).objectStore(CACHE).get(LAST_SAVED));
      if (cached && 'pinnedId' in cached && !id) return readOfflineProject(cached.pinnedId);
      if (cached && 'id' in cached && (!id || cached.id === id)) return cached;
    } catch { /* recover from the legacy cache */ }
  }
  const legacy = legacyCachedProject(LEGACY_CACHE_KEY);
  return legacy && (!id || legacy.id === id) ? legacy : null;
}

export async function pinOfflineProject(project: Project): Promise<boolean> {
  const db = await database();
  const name = offlineKey(project.id);
  try {
    if (db) {
      const legacy = localValue(name);
      const transaction = db.transaction([CACHE, SUMMARIES], 'readwrite');
      await commit(transaction, () => {
        const cache = transaction.objectStore(CACHE);
        cache.put(project, name);
        transaction.objectStore(SUMMARIES).put(offlineInfo(project));
        const last = cache.get(LAST_SAVED);
        last.onsuccess = () => {
          const previous = last.result as LastCached | undefined;
          if (previous && 'id' in previous && previous.id === project.id) {
            cache.put({ pinnedId: project.id } satisfies LastCached, LAST_SAVED);
          }
        };
      });
      clearLegacy(name, legacy);
    } else localStorage.setItem(name, JSON.stringify(project));
    notifyCopiesChanged();
    return true;
  } catch { return false; }
}

export async function removeOfflineProject(id: string): Promise<boolean> {
  const name = offlineKey(id);
  const db = await database();
  try {
    if (db) {
      const transaction = db.transaction([CACHE, SUMMARIES], 'readwrite');
      await commit(transaction, () => {
        const cache = transaction.objectStore(CACHE);
        cache.delete(name);
        transaction.objectStore(SUMMARIES).delete(name);
        const last = cache.get(LAST_SAVED);
        last.onsuccess = () => {
          const current = last.result as LastCached | undefined;
          if (current && ('pinnedId' in current ? current.pinnedId : current.id) === id) cache.delete(LAST_SAVED);
        };
      });
    }
    clearLegacy(name, localValue(name));
    const last = localValue(LEGACY_CACHE_KEY);
    if (last && legacyCachedProject(LEGACY_CACHE_KEY)?.id === id) clearLegacy(LEGACY_CACHE_KEY, last);
    notifyCopiesChanged();
    return true;
  } catch { return false; }
}

export async function writeCachedProject(project: Project): Promise<void> {
  const db = await database();
  try {
    if (db) {
      const raw = localValue(LEGACY_CACHE_KEY);
      const transaction = db.transaction([CACHE, SUMMARIES], 'readwrite');
      await commit(transaction, () => {
        const cache = transaction.objectStore(CACHE);
        const summaries = transaction.objectStore(SUMMARIES);
        const name = offlineKey(project.id);
        const pinned = summaries.get(name);
        pinned.onsuccess = () => {
          if (pinned.result) {
            cache.put(project, name);
            summaries.put(offlineInfo(project));
            cache.put({ pinnedId: project.id } satisfies LastCached, LAST_SAVED);
          } else cache.put(project, LAST_SAVED);
        };
      });
      clearLegacy(LEGACY_CACHE_KEY, raw);
      notifyCopiesChanged();
    } else {
      const json = JSON.stringify(project);
      if (localValue(offlineKey(project.id))) localStorage.setItem(offlineKey(project.id), json);
      localStorage.setItem(LEGACY_CACHE_KEY, json);
    }
  } catch { /* the server still has the saved project */ }
}
