// @vitest-environment happy-dom
// The same count for the browser-storage fallback: without IndexedDB every draft is a local-storage entry, where the copies
// grow towards the quota even faster.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createReferenceProject, type Project } from '@aidc/core';

const storage = vi.hoisted(() => {
  // no IndexedDB in this file: the draft store falls back to local storage (it decides once, when the module loads)
  Object.defineProperty(globalThis, 'indexedDB', { value: undefined, configurable: true, writable: true });
  return { drafts: null as null | typeof import('../src/app/projectDrafts.ts') };
});
beforeEach(async () => { localStorage.clear(); storage.drafts = await import('../src/app/projectDrafts.ts'); });
afterEach(() => { localStorage.clear(); });

const base = createReferenceProject({ pods: 1 }).project;
const stamp = (n: number): Project => ({ ...structuredClone(base), name: 'Two tabs', updatedAt: new Date(Date.UTC(2026, 11, 13, 9, 0, 0, n)).toISOString() });

it('two tabs autosaving one project keep only the newest recovery copies in local storage', async () => {
  const { MAX_RECOVERY_COPIES, PROJECT_DRAFT_PREFIX, writeProjectDraft } = storage.drafts!;
  for (let n = 1; n <= 12; n++) await writeProjectDraft(stamp(n), 'r', { recoveryLabel: 'recovered', previousAttempt: `other-${n}` });
  const entries = Object.keys(localStorage).filter((name) => name.startsWith(PROJECT_DRAFT_PREFIX))
    .map((name) => ({ name, draft: JSON.parse(localStorage.getItem(name)!) as { recoveredFrom?: string; recoveredSourceUpdatedAt?: string; project: { updatedAt: string } } }));
  const copies = entries.filter((entry) => entry.draft.recoveredFrom === base.id);
  expect(copies).toHaveLength(MAX_RECOVERY_COPIES);
  // … and the newest: the drafts stored before the last two writes
  expect(copies.map((copy) => copy.draft.recoveredSourceUpdatedAt).sort()).toEqual([stamp(10).updatedAt, stamp(11).updatedAt]);
  // the project's own draft is the latest write
  expect(entries.filter((entry) => !entry.draft.recoveredFrom)).toHaveLength(1);
});
