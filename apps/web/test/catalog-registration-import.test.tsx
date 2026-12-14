// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import {
  builtinCatalog, createReferenceProject, libraryWithRegistration, registrationRecord, resolveCatalog, setActiveCatalog,
  type CatalogItem, type Project,
} from '@aidc/core';
import { CatalogPanel, validateCatalogItem } from '../src/panels/CatalogPanel.tsx';
import { libraryCache, useApp } from '../src/store/appStore.ts';

// Measured before this was seen to:
// 1. Registering a built-in GPU rack or switch to a template slot puts a registration-only record in the library
//    (without `compute` or `switch` specs). Exporting the library and importing that exact JSON failed in
//    `validateCatalogItem` ("A GPU rack needs compute.gpus > 0" / "catalog.val.switch").
// 2. Importing a library JSON that contains a registration-only record into the Project layer copied the 1x1x1
//    placeholder straight into `project.catalogExtensions`, clobbering the built-in item's specs.
const initial = useApp.getState();

beforeEach(() => {
  const { project } = createReferenceProject({ pods: 1 });
  libraryCache.items = [];
  libraryCache.cables = [];
  useApp.setState({ ...initial, bootStatus: 'ready', projectLoading: null, serverOnline: false, uiLocale: 'en', project, toast: null, dirty: false });
});

afterEach(() => {
  libraryCache.items = [];
  libraryCache.cables = [];
  setActiveCatalog(null);
  useApp.setState(initial);
});

describe('registration-only catalog records across validation and JSON import', () => {
  const gpuRack = (): CatalogItem => builtinCatalog().list().find((it) => it.category === 'gpu-rack' && (it.compute?.gpus ?? 0) > 0)!;
  const swItem = (): CatalogItem => builtinCatalog().list().find((it) => it.category === 'switch' && it.switch != null)!;

  it('validateCatalogItem accepts registration-only records for GPU racks and switches', () => {
    const gpuRec = registrationRecord(gpuRack(), ['std-eia-liquid-uqd-du:primary']);
    const swRec = registrationRecord(swItem(), ['custom:primary']);
    expect(validateCatalogItem(gpuRec, new Set())).toEqual([]);
    expect(validateCatalogItem(swRec, new Set())).toEqual([]);
    // a real (non-registration) GPU rack without compute is still rejected
    const badGpu = { ...gpuRec, meta: {} } as CatalogItem;
    expect(validateCatalogItem(badGpu, new Set())).toContain('catalog.val.gpuRack');
    // a registration-only record with malformed templateSlots is rejected
    // and one whose slots are missing, empty, or not "<templateId>:<slotId>"
    for (const templateSlots of ['not-an-array', [], ['nocolon'], ['a:b', 7]]) {
      const badSlots = { ...gpuRec, meta: { registrationOnly: true, templateSlots } } as unknown as CatalogItem;
      expect(validateCatalogItem(badSlots, new Set())).toEqual(['catalog.val.registrationSlots']);
    }
  });

  it('a built-in item with a registration in the library is shown as built-in — not to edit — and its registration can be removed from the library', async () => {
    // a built-in switch no equipment of the project uses (removing asks about the equipment that uses the item)
    const base = builtinCatalog().list().find((it) => it.category === 'switch' && it.switch != null && !useApp.getState().project.equipment.some((e) => e.catalogId === it.id))!;
    const lib = libraryWithRegistration({ items: [], cables: [] }, base, builtinCatalog().items, 'custom:primary');
    libraryCache.items = lib.items!.map((it) => ({ ...it, origin: 'library' as const }));
    setActiveCatalog(resolveCatalog(useApp.getState().project, libraryCache));
    const { container } = render(<CatalogPanel />);
    const cell = container.querySelector(`span[title="${base.id}"]`)!;
    expect(cell).not.toBeNull();
    await act(async () => { fireEvent.click(cell); });
    // measured before: the item came out 'library' — with the Edit button of a library item, on a built-in item
    const row = cell.closest('tr')!;
    expect([...row.querySelectorAll('.badge')].some((b) => /^Built-in$/.test(b.textContent ?? ''))).toBe(true);
    const buttons = [...container.querySelectorAll('button')].map((b) => b.textContent ?? '');
    expect(buttons.some((b) => /^\s*Edit\s*$/.test(b))).toBe(false);
    const unregister = container.querySelector('button[data-unregister]');
    expect(unregister).not.toBeNull();
    await act(async () => { fireEvent.click(unregister); });
    expect(libraryCache.items.some((x) => x.id === base.id)).toBe(false);
  });

  it('importing a library JSON containing a registration-only record into Project registers the slot without clobbering the built-in item', async () => {
    const base = gpuRack();
    const lib = libraryWithRegistration({ items: [], cables: [] }, base, builtinCatalog().items, 'std-eia-liquid-uqd-du:primary');
    const custom: CatalogItem = { ...base, id: 'imported-custom-rack', name: 'Imported Custom Rack', source: 'user', origin: undefined };
    const cable = { ...builtinCatalog().cableList()[0], id: 'imported-cable', name: 'Imported cable' };
    const exportedJson = JSON.stringify({ items: [...lib.items!, custom], cables: [cable] });

    const { container } = render(<CatalogPanel />);
    const input = container.querySelector('input[type="file"][accept="application/json,.json"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    const file = new File([exportedJson], 'aidc-catalog-library.json', { type: 'application/json' });
    await act(async () => { fireEvent.change(input, { target: { files: [file] } }); await file.text(); });
    expect(useApp.getState().toast).toMatchObject({ kind: 'ok' });

    const p: Project = useApp.getState().project;
    // the custom item went to catalogExtensions, the registration record went to templateRegistry
    expect((p.catalogExtensions ?? []).map((x) => x.id)).toEqual(['imported-custom-rack']);
    expect(p.templateRegistry).toContainEqual({ templateId: 'std-eia-liquid-uqd-du', slotId: 'primary', catalogId: base.id });
    expect((p.cableExtensions ?? []).map((x) => x.id)).toEqual(['imported-cable']);
    expect(useApp.getState().toast?.text).toMatch(/1 registrations were made/);
    // the built-in item keeps its real specs and builtin origin
    const resolved = resolveCatalog(p, null).items.get(base.id)!;
    expect(resolved.origin).toBe('builtin');
    expect(resolved.power).toEqual(base.power);
    expect(resolved.compute).toEqual(base.compute);
  });
});
