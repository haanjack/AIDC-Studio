import { describe, expect, it } from 'vitest';
import type { CatalogLibrary } from '@aidc/core';
import { mergeLibraries, sameEntry } from '../src/app/libraryMerge.ts';

// The server refuses a library saved on a revision that is no longer current and sends the library as it is. What is saved
// then is the two merged — with what this browser had before its edits, when that is known. An entry is its content; what
// happens to each is decided per entry, so that a change in one place costs nothing in the other.
const entry = (id: string, extra: object = {}) => ({ id, name: id, ...extra });
const lib = (ids: string[], extra: Record<string, object> = {}): CatalogLibrary => ({ items: ids.map((id) => entry(id, extra[id])), cables: [] });
const ids = (merged: CatalogLibrary) => merged.items?.map((item) => item.id);
const names = (merged: CatalogLibrary, id: string) => merged.items?.find((item) => item.id === id)?.name;

describe('merging a library with the server\'s', () => {
  it('what was added on the server in the meantime is kept, and what was added here', () => {
    const base = lib(['a']);
    const { library, outcome } = mergeLibraries(base, lib(['a', 'mine']), lib(['a', 'theirs']));
    expect(ids(library)).toEqual(['a', 'mine', 'theirs']);
    expect(outcome).toEqual({ kept: 1, conflicts: [] });
  });

  it('an entry changed here and not there is this version; changed there and not here is that one', () => {
    const base = lib(['a', 'b']);
    const { library, outcome } = mergeLibraries(base, lib(['a', 'b'], { a: { name: 'changed here' } }), lib(['a', 'b'], { b: { name: 'changed there' } }));
    expect(names(library, 'a')).toBe('changed here');
    expect(names(library, 'b')).toBe('changed there');
    expect(outcome).toEqual({ kept: 0, conflicts: [] });
  });

  it('an entry changed in both places: the server\'s version is kept, and it is said', () => {
    const base = lib(['a', 'b']);
    const { library, outcome } = mergeLibraries(base, lib(['a', 'b'], { a: { name: 'here' }, b: { name: 'b here' } }), lib(['a', 'b'], { a: { name: 'there' } }));
    expect(names(library, 'a')).toBe('there');
    expect(names(library, 'b')).toBe('b here');
    expect(outcome).toEqual({ kept: 0, conflicts: ['a'] });
  });

  it('deleted here, and not changed there: stays deleted. Deleted here and changed there: kept, as the server has it', () => {
    const base = lib(['gone', 'kept']);
    // gone is still on the server, as it was; kept was changed there since
    const { library, outcome } = mergeLibraries(base, lib([]), lib(['gone', 'kept'], { kept: { name: 'changed there' } }));
    expect(ids(library)).toEqual(['kept']);
    expect(names(library, 'kept')).toBe('changed there');
    expect(outcome).toEqual({ kept: 1, conflicts: [] });
  });

  it('deleted on the server, and not changed here: stays deleted. Deleted there and changed here: this version', () => {
    const base = lib(['gone', 'both', 'kept']);
    // gone: deleted there, changed here. both: deleted there, not changed here. kept: still there.
    const { library, outcome } = mergeLibraries(base, lib(['gone', 'both', 'kept'], { gone: { name: 'changed here' } }), lib(['kept']));
    expect(ids(library)).toEqual(['gone', 'kept']);
    expect(names(library, 'gone')).toBe('changed here');
    expect(outcome).toEqual({ kept: 0, conflicts: [] });
  });

  it('the same id added in both places, with other content: the server\'s is kept, and it is said', () => {
    const { library, outcome } = mergeLibraries(lib(['a']), lib(['a', 'new'], { new: { name: 'mine' } }), lib(['a', 'new'], { new: { name: 'theirs' } }));
    expect(names(library, 'new')).toBe('theirs');
    expect(outcome).toEqual({ kept: 0, conflicts: ['new'] });
  });

  it('without a base — what this browser had before its edits is not known — nothing of the server\'s is dropped, and an entry in both is this browser\'s', () => {
    const { library, outcome } = mergeLibraries(null, lib(['a'], { a: { name: 'here' } }), lib(['a', 'theirs']));
    expect(ids(library)).toEqual(['a', 'theirs']);
    expect(names(library, 'a')).toBe('here');
    expect(outcome).toEqual({ kept: 1, conflicts: [] });
  });

  it('cables are merged as items are, and counted with them', () => {
    const base = { items: [], cables: [entry('c1')] };
    const { library, outcome } = mergeLibraries(base, { items: [], cables: [entry('c1', { name: 'here' }), entry('c-mine')] }, { items: [], cables: [entry('c1', { name: 'there' }), entry('c-theirs')] });
    expect(library.cables.map((cable) => `${cable.id}:${cable.name}`)).toEqual(['c1:there', 'c-mine:c-mine', 'c-theirs:c-theirs']);
    expect(outcome).toEqual({ kept: 1, conflicts: ['c1'] });
  });

  it('nothing changed on the server: the library as saved, and nothing to say', () => {
    const { library, outcome } = mergeLibraries(lib(['a']), lib(['a', 'mine']), lib(['a']));
    expect(ids(library)).toEqual(['a', 'mine']);
    expect(outcome).toEqual({ kept: 0, conflicts: [] });
  });
});

describe('the same content', () => {
  it('whatever the order of the fields, and of the fields within', () => {
    expect(sameEntry({ a: 1, b: { x: 1, y: [1, { z: 2, w: 3 }] } }, { b: { y: [1, { w: 3, z: 2 }], x: 1 }, a: 1 })).toBe(true);
    expect(sameEntry({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameEntry({ a: 1 }, { a: 1, b: undefined })).toBe(true);
    expect(sameEntry(undefined, undefined)).toBe(true);
    expect(sameEntry(undefined, {})).toBe(false);
  });
});
