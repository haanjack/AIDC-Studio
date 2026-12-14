import type { CableType, CatalogItem, CatalogLibrary } from '@aidc/core';

/**
 * What became of a library that had to be merged with the server's before it was saved — the server had refused the save
 * because the library had changed there since the one being saved was made from (412).
 */
export interface MergeOutcome {
  /** Entries that were on the server and not in the library being saved: added or changed there in the meantime. */
  kept: number;
  /** Entries changed in both places since `base`: the server's version is saved, the change made here is not. */
  conflicts: string[];
}

/** The same content, whatever the order of the fields. */
export function sameEntry(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'undefined';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().filter((key) => record[key] !== undefined).map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`;
}

type Entry = { id: string };

function mergeKind(base: Entry[] | null, mine: Entry[], theirs: Entry[], conflicts: string[]): { merged: Entry[]; kept: number } {
  const before = new Map((base ?? []).map((entry) => [entry.id, entry]));
  const here = new Map(mine.map((entry) => [entry.id, entry]));
  const there = new Map(theirs.map((entry) => [entry.id, entry]));
  const merged: Entry[] = [];
  for (const entry of mine) {
    const was = base ? before.get(entry.id) : undefined;
    const theirs_ = there.get(entry.id);
    if (base && sameEntry(entry, was)) {
      // not changed here: as the server has it — or not at all, if it was deleted there
      if (theirs_) merged.push(theirs_);
    } else if (!theirs_ || !base || sameEntry(theirs_, was)) {
      // changed here, and not there — or there is no saying what changed where (no base): this version
      merged.push(entry);
    } else {
      // changed in both places: the server's version is kept, and it is said
      conflicts.push(entry.id);
      merged.push(theirs_);
    }
  }
  let kept = 0;
  for (const entry of theirs) {
    if (here.has(entry.id)) continue;
    // deleted here and not changed there since: stays deleted
    if (base && sameEntry(entry, before.get(entry.id))) continue;
    merged.push(entry);
    kept++;
  }
  return { merged, kept };
}

/**
 * Merge a library that is being saved (`mine`) with the library as the server has it (`theirs`), given what this browser
 * had before the edits (`base`) — when it is known. Without a base nothing tells an entry deleted here from one never had:
 * every entry of the server's that is not in `mine` is kept, and an entry in both is this browser's.
 *
 * Measured before there was a merge at all: two people each added an entry to the same library; the later save took the
 * other's away, and neither was told.
 */
export function mergeLibraries(base: CatalogLibrary | null, mine: CatalogLibrary, theirs: CatalogLibrary): { library: Required<CatalogLibrary>; outcome: MergeOutcome } {
  const was = (list: unknown[] | undefined): Entry[] | null => (base ? (list ?? []) as Entry[] : null);
  const conflicts: string[] = [];
  const items = mergeKind(was(base?.items), (mine.items ?? []) as Entry[], (theirs.items ?? []) as Entry[], conflicts);
  const cables = mergeKind(was(base?.cables), (mine.cables ?? []) as Entry[], (theirs.cables ?? []) as Entry[], conflicts);
  return { library: { items: items.merged as CatalogItem[], cables: cables.merged as CableType[] }, outcome: { kept: items.kept + cables.kept, conflicts } };
}
