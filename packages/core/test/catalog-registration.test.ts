import { afterEach, describe, expect, it } from 'vitest';
import {
  builtinCatalog, findCatalogItem, libraryWithRegistration, registrationRecord, resolveCatalog, setActiveCatalog,
  type CatalogItem, type Project,
} from '../src/index.ts';

// Measured before this was seen to:
// 1. A registration-only library record adds template-slot tags to a built-in item. `mergeRegistrationRecords` kept
//    `origin: b.origin` ('builtin'), and then `resolveCatalog` wrapped its return value in `tag(..., 'library')` —
//    retagging the built-in item as 'library' so the UI showed it as an editable/deletable library item.
// 2. `resolveCatalog` did not run `mergeRegistrationRecords` on `project.catalogExtensions`: a registration-only record
//    in `catalogExtensions` replaced the built-in item wholesale with its 1x1x1, zero-power, no-compute placeholder.
afterEach(() => setActiveCatalog(null));

describe('registration-only records in resolveCatalog', () => {
  const gpuRack = (): CatalogItem => builtinCatalog().list().find((it) => it.category === 'gpu-rack' && (it.compute?.gpus ?? 0) > 0)!;

  it('keeps the built-in origin when a library registration record adds template slots', () => {
    const base = gpuRack();
    const lib = libraryWithRegistration({ items: [], cables: [] }, base, builtinCatalog().items, 'std-eia-liquid-uqd-du:primary');
    const resolved = resolveCatalog(null, lib).items.get(base.id)!;
    expect(resolved.origin).toBe('builtin');
    expect(resolved.power).toEqual(base.power);
    expect(resolved.compute).toEqual(base.compute);
    expect(resolved.meta?.templateSlots).toContain('std-eia-liquid-uqd-du:primary');
    // a real library item still gets origin 'library'
    const custom: CatalogItem = { ...base, id: 'custom-lib-rack', name: 'Custom Library Rack', origin: undefined };
    const both = resolveCatalog(null, { items: [...lib.items!, custom], cables: [] });
    expect(both.items.get(base.id)!.origin).toBe('builtin');
    expect(both.items.get('custom-lib-rack')!.origin).toBe('library');
  });

  it('merges a registration-only record in project.catalogExtensions into the base item instead of clobbering it', () => {
    const base = gpuRack();
    const rec = registrationRecord(base, ['std-eia-air-du:primary']);
    const project = { catalogExtensions: [rec], cableExtensions: [] } as Pick<Project, 'catalogExtensions' | 'cableExtensions'>;
    const resolved = resolveCatalog(project, null).items.get(base.id)!;
    expect(resolved.origin).toBe('builtin');
    expect(resolved.dims).toEqual(base.dims);
    expect(resolved.power).toEqual(base.power);
    expect(resolved.compute).toEqual(base.compute);
    expect(resolved.meta?.templateSlots).toContain('std-eia-air-du:primary');
    // a real project extension still gets origin 'project'
    const ext: CatalogItem = { ...base, id: 'custom-prj-rack', name: 'Custom Project Rack', origin: undefined };
    const withBoth = resolveCatalog({ catalogExtensions: [rec, ext], cableExtensions: [] }, null);
    expect(withBoth.items.get(base.id)!.origin).toBe('builtin');
    expect(withBoth.items.get('custom-prj-rack')!.origin).toBe('project');
  });

  it('preserves slots from both library and project registration records without losing base specs', () => {
    const base = gpuRack();
    const lib = libraryWithRegistration({ items: [], cables: [] }, base, builtinCatalog().items, 'std-eia-liquid-uqd-du:primary');
    const prjRec = registrationRecord(base, ['std-eia-air-du:primary']);
    const index = resolveCatalog({ catalogExtensions: [prjRec], cableExtensions: [] }, lib);
    setActiveCatalog(index);
    const resolved = findCatalogItem(base.id)!;
    expect(resolved.origin).toBe('builtin');
    expect(resolved.power).toEqual(base.power);
    expect(resolved.meta?.templateSlots).toContain('std-eia-liquid-uqd-du:primary');
    expect(resolved.meta?.templateSlots).toContain('std-eia-air-du:primary');
  });
});
