import type { Project } from '@aidc/core';

interface ProjectDraft {
  savedAttempt: string;
  project: Project;
  baseRevision: string | null;
}

const key = (id: string) => `aidc:projectDraft:${id}`;

export function readProjectDraft(id: string): ProjectDraft | undefined {
  try {
    const draft = JSON.parse(localStorage.getItem(key(id)) ?? 'null') as ProjectDraft | null;
    if (draft?.project.id === id && draft.project.schemaVersion === 1 && Array.isArray(draft.project.halls)
      && typeof draft.savedAttempt === 'string' && (draft.baseRevision === null || typeof draft.baseRevision === 'string')) return draft;
  } catch { /* unavailable or corrupt browser storage */ }
  return undefined;
}

export function writeProjectDraft(project: Project, baseRevision: string | null): string | undefined {
  const savedAttempt = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  try {
    localStorage.setItem(key(project.id), JSON.stringify({ savedAttempt, project, baseRevision } satisfies ProjectDraft));
    return savedAttempt;
  } catch { return undefined; }
}

/** Retire only the snapshot the server saved, or advance the base of a newer edit from the same tab. */
export function settleProjectDraft(project: Project, savedAttempt?: string, next?: { project: Project; baseRevision: string }): void {
  const current = readProjectDraft(project.id);
  if (!current) return;
  if (savedAttempt ? current.savedAttempt !== savedAttempt : JSON.stringify(current.project) !== JSON.stringify(project)) return;
  try { localStorage.removeItem(key(project.id)); } catch { /* keep the recoverable copy */ }
  if (next) writeProjectDraft(next.project, next.baseRevision);
}
