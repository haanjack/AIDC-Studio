import type { Project } from '@aidc/core';
import type { ProjectListItem } from './api.ts';

export interface ProjectDraft {
  savedAttempt: string;
  project: Project;
  baseRevision: string | null;
  pendingCreation?: true;
}

interface ProjectDraftInfo extends ProjectListItem {
  savedAttempt: string;
  baseRevision: string | null;
  pendingCreation?: true;
}

export const PROJECT_DRAFT_PREFIX = 'aidc:projectDraft:';
export const PROJECT_DRAFT_CHANGE = 'aidc:projectDraftChanged';
const LEGACY_CACHE_KEY = 'aidc:project';
const DRAFTS = 'drafts';
const SUMMARIES = 'summaries';
const CACHE = 'cache';
const LAST_SAVED = 'last';
const key = (id: string) => PROJECT_DRAFT_PREFIX + id;
const attemptId = () => globalThis.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random();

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
      request.onerror = () => resolve(undefined);
      request.onblocked = () => { blocked = true; resolve(undefined); };
    } catch { resolve(undefined); }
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
  try { localStorage.setItem(PROJECT_DRAFT_CHANGE, attemptId()); } catch { /* a tab also refreshes its list when focused */ }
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

export async function listBrowserCopies(): Promise<ProjectListItem[]> {
  // Keep the list responsive when a project contains large assets.
  const summaries = new Map<string, ProjectDraftInfo>();
  const db = await database();
  if (db) {
    try {
      const stored = await requestValue<ProjectDraftInfo[]>(db.transaction(SUMMARIES).objectStore(SUMMARIES).getAll());
      for (const info of stored) summaries.set(info.id, info);
    } catch { /* legacy copies can still be listed */ }
  }
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const name = localStorage.key(index);
      if (!name?.startsWith(PROJECT_DRAFT_PREFIX)) continue;
      const id = name.slice(PROJECT_DRAFT_PREFIX.length);
      if (summaries.has(id)) continue;
      const legacy = legacyDraft(id);
      if (legacy) summaries.set(id, draftInfo(legacy.draft));
    }
  } catch { /* browser storage is unavailable */ }
  return [...summaries.values()].filter(info => info.pendingCreation).map(({ id, name, updatedAt, halls }) => ({ id, name, updatedAt, halls }));
}

export async function writeProjectDraft(project: Project, baseRevision: string | null, pendingCreation = false): Promise<ProjectDraft | undefined> {
  const draft: ProjectDraft = { savedAttempt: attemptId(), project, baseRevision, ...(pendingCreation ? { pendingCreation: true } : {}) };
  const db = await database();
  try {
    if (db) {
      const raw = localValue(key(project.id));
      const transaction = db.transaction([DRAFTS, SUMMARIES], 'readwrite');
      await commit(transaction, () => storeDraft(transaction, draft));
      clearLegacy(key(project.id), raw);
      if (pendingCreation) notifyCopiesChanged();
    } else localStorage.setItem(key(project.id), JSON.stringify(draft));
    return draft;
  } catch { return undefined; }
}

/** Retire the saved attempt or atomically advance the base of a newer edit from this tab. */
export async function settleProjectDraft(project: Project, savedAttempt?: string, next?: { project: Project; baseRevision: string }): Promise<void> {
  const id = project.id;
  const matches = (draft: ProjectDraft | ProjectDraftInfo | undefined) => draft && (savedAttempt
    ? draft.savedAttempt === savedAttempt : 'project' in draft && JSON.stringify(draft.project) === JSON.stringify(project));
  const nextDraft: ProjectDraft | undefined = next && { ...next, savedAttempt: attemptId() };
  const db = await database();
  try {
    if (db) {
      const transaction = db.transaction([DRAFTS, SUMMARIES], 'readwrite');
      const records = transaction.objectStore(DRAFTS);
      const summaries = transaction.objectStore(SUMMARIES);
      let hasIndexedDraft = false;
      let copyChanged = false;
      await commit(transaction, () => {
        const request = savedAttempt ? summaries.get(id) : records.get(id);
        request.onsuccess = () => {
          const current = request.result as ProjectDraft | ProjectDraftInfo | undefined;
          hasIndexedDraft = !!current;
          if (!matches(current)) return;
          try {
            if (nextDraft) storeDraft(transaction, nextDraft);
            else { records.delete(id); summaries.delete(id); }
            copyChanged = !!current?.pendingCreation;
          } catch { transaction.abort(); }
        };
      });
      if (copyChanged) notifyCopiesChanged();
      if (hasIndexedDraft) return;
    }
    const legacy = legacyDraft(id);
    if (!legacy || !matches(legacy.draft)) return;
    if (nextDraft) await writeProjectDraft(nextDraft.project, nextDraft.baseRevision);
    else clearLegacy(key(id), legacy.raw);
  } catch { /* keep the recoverable copy if the transaction fails */ }
}

export async function readCachedProject(): Promise<Project | null> {
  const db = await database();
  if (db) {
    try {
      const cached = await requestValue<Project | undefined>(db.transaction(CACHE).objectStore(CACHE).get(LAST_SAVED));
      if (cached) return cached;
    } catch { /* recover from the legacy cache */ }
  }
  try { return JSON.parse(localValue(LEGACY_CACHE_KEY) ?? 'null') as Project | null; }
  catch { return null; }
}

export async function writeCachedProject(project: Project): Promise<void> {
  const db = await database();
  try {
    if (db) {
      const raw = localValue(LEGACY_CACHE_KEY);
      const transaction = db.transaction(CACHE, 'readwrite');
      await commit(transaction, () => transaction.objectStore(CACHE).put(project, LAST_SAVED));
      clearLegacy(LEGACY_CACHE_KEY, raw);
    } else localStorage.setItem(LEGACY_CACHE_KEY, JSON.stringify(project));
  } catch { /* the server still has the saved project */ }
}
