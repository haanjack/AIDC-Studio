import type { CableType, CatalogItem, Project } from '../model/types.ts';
import { CABLE_TYPES, CATALOG } from './catalog.ts';
import { mergeRegistrationRecords } from './checks.ts';

/**
 * Catalog registry (v2 contract).
 *
 * Effective catalog = builtin ∪ server/global library ∪ project.catalogExtensions (later layers win on id
 * collision; every item is tagged with `origin`). Engines, docs, exporters, the viewer and the server all read the
 * *active* index through `findCatalogItem` / `getCatalogItem` / `catalogItems()` / `cableTypes()` in catalog.ts;
 * the default active index is the builtin catalog so nothing changes for callers that never touch the registry.
 *
 * Activation:
 *   - `withCatalog(index, fn)` sets the index, runs the synchronous `fn` and restores the previous index (finally).
 *     `analyzeProject` and every server request handler use this.
 *   - `setActiveCatalog(index)` publishes an index for long-lived consumers (web store, workers).
 *
 * The registry is deliberately synchronous and global (module state) so the ~60 existing `findCatalogItem`
 * call sites keep working unchanged. Async code must not rely on `withCatalog` spanning an `await`.
 */
export interface CatalogIndex {
  items: Map<string, CatalogItem>;
  cables: Map<string, CableType>;
  /** Non-project base layer (builtin ∪ library) so inner resolveCatalog(otherProject) preserves library without leaking stale project extensions. */
  readonly base?: CatalogIndex;
  list(): CatalogItem[];
  cableList(): CableType[];
}

export interface CatalogLibrary {
  items?: CatalogItem[];
  cables?: CableType[];
}

function makeIndex(items: Iterable<CatalogItem>, cables: Iterable<CableType>, base?: CatalogIndex): CatalogIndex {
  const im = new Map<string, CatalogItem>();
  for (const it of items) im.set(it.id, it);
  const cm = new Map<string, CableType>();
  for (const c of cables) cm.set(c.id, c);
  const index: CatalogIndex = {
    items: im,
    cables: cm,
    list: () => [...im.values()],
    cableList: () => [...cm.values()],
  };
  (index as { base?: CatalogIndex }).base = base ?? index;
  return index;
}

const tag = <T extends { origin?: CatalogItem['origin'] }>(xs: readonly T[] | undefined, origin: NonNullable<CatalogItem['origin']>): T[] =>
  (xs ?? []).map((x) => (x.origin === origin ? x : { ...x, origin }));

let builtin: CatalogIndex | null = null;

/**
 * Builtin catalog index (CATALOG ∪ CABLE_TYPES), built lazily on first use.
 * Builtin objects keep their identity (origin is stamped in place) so `findCatalogItem(id) === CATALOG[i]` still holds.
 */
export function builtinCatalog(): CatalogIndex {
  if (!builtin) {
    for (const it of CATALOG) if (!it.origin) it.origin = 'builtin';
    for (const c of CABLE_TYPES) if (!c.origin) c.origin = 'builtin';
    builtin = makeIndex(CATALOG, CABLE_TYPES);
  }
  return builtin;
}

/**
 * Resolve the effective catalog for a project: builtin ∪ library ∪ project extensions (later wins).
 * Both arguments are optional so `resolveCatalog()` is simply the builtin index.
 *
 * S3 note: when `library` is omitted (`undefined`), the base layer is the *currently active* index instead of the bare
 * builtin one, so `analyzeProject` (which calls `resolveCatalog(project)` inside `withCatalog(builtin ∪ library ∪ …)`)
 * keeps the server / web library layer instead of dropping it. Passing `library: null` forces the builtin base.
 * With nothing activated the two are identical, so every v2-contract guarantee (identity, layering) still holds.
 */
interface ResolvedCacheEntry {
  itemsRef: readonly CatalogItem[] | undefined;
  cablesRef: readonly CableType[] | undefined;
  itemElems: readonly CatalogItem[];
  cableElems: readonly CableType[];
  index: CatalogIndex;
}

const resolvedCache = new WeakMap<CatalogIndex, ResolvedCacheEntry[]>();

function sameElems<T>(cached: readonly T[], current: readonly T[] | undefined): boolean {
  const len = current?.length ?? 0;
  if (cached.length !== len) return false;
  for (let i = 0; i < len; i++) if (cached[i] !== current![i]) return false;
  return true;
}

function memoResolve(base: CatalogIndex, extItems: readonly CatalogItem[] | undefined, extCables: readonly CableType[] | undefined, build: () => CatalogIndex): CatalogIndex {
  let list = resolvedCache.get(base);
  if (list) {
    for (const entry of list) {
      if (entry.itemsRef === extItems && entry.cablesRef === extCables && sameElems(entry.itemElems, extItems) && sameElems(entry.cableElems, extCables)) {
        return entry.index;
      }
    }
  }
  const index = build();
  const entry: ResolvedCacheEntry = {
    itemsRef: extItems,
    cablesRef: extCables,
    itemElems: extItems ? [...extItems] : [],
    cableElems: extCables ? [...extCables] : [],
    index,
  };
  if (!list) resolvedCache.set(base, [entry]);
  else {
    list.unshift(entry);
    if (list.length > 8) list.length = 8;
  }
  return index;
}

export function resolveCatalog(project?: Pick<Project, 'catalogExtensions' | 'cableExtensions'> | null, library?: CatalogLibrary | null): CatalogIndex {
  const activeIndex = getActiveCatalog();
  const b = library === undefined ? (activeIndex.base ?? activeIndex) : builtinCatalog();
  const libBase = library?.items?.length || library?.cables?.length
    ? memoResolve(b, library?.items, library?.cables, () => {
      // stream T4 (#4): registration-only library records add meta.templateSlots to the current base item instead of hiding it.
      // The library's own items are tagged first; a record then comes back as the base item it registers — with that item's
      // origin. (Tagged after the merge, the built-in item came out 'library': shown as one the user may edit or delete.)
      const libItems = library?.items?.length ? mergeRegistrationRecords(b.items, tag(library.items, 'library')) : [];
      const libCables = library?.cables?.length ? tag(library.cables, 'library') : [];
      return makeIndex([...b.items.values(), ...libItems], [...b.cables.values(), ...libCables]);
    })
    : b;
  const extItems = project?.catalogExtensions;
  const extCables = project?.cableExtensions;
  if (!extItems?.length && !extCables?.length) return libBase;
  return memoResolve(libBase, extItems, extCables, () => {
    // a registration-only record among the extensions is a registration here too: merged into the item it registers, as one in
    // the library is. Taken for an item, it put a 1 × 1 × 1 m, 0 kW placeholder where the built-in item was.
    const prjItems = extItems?.length ? mergeRegistrationRecords(libBase.items, tag(extItems, 'project')) : [];
    const prjCables = extCables?.length ? tag(extCables, 'project') : [];
    return makeIndex([...libBase.items.values(), ...prjItems], [...libBase.cables.values(), ...prjCables], libBase);
  });
}

let active: CatalogIndex | null = null;

/** Publish an index for long-lived consumers (web store, workers). `null` restores the builtin catalog. */
export function setActiveCatalog(index: CatalogIndex | null): void {
  active = index;
}

/** The index every catalog lookup reads from (builtin when nothing was activated). */
export function getActiveCatalog(): CatalogIndex {
  return active ?? builtinCatalog();
}

/** Run a synchronous function with `index` active, restoring the previous index afterwards. */
export function withCatalog<T>(index: CatalogIndex, fn: () => T): T {
  const prev = active;
  active = index;
  try {
    return fn();
  } finally {
    active = prev;
  }
}
