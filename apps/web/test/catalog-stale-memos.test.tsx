// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import {
  analyzeProject, builtinCatalog, createReferenceProject, resolveCatalog, setActiveCatalog,
  type CableType, type CatalogItem, type Project,
} from '@aidc/core';
import { ArchitecturePanel } from '../src/panels/ArchitecturePanel.tsx';
import { HydraulicsPanel } from '../src/panels/HydraulicsPanel.tsx';
import { FacilityServicePlanning } from '../src/planning/FacilityServicePlanning.tsx';
import { CableWorkspace } from '../src/panels/CableWorkspace.tsx';
import { libraryCache, useApp } from '../src/store/appStore.ts';

// Measured before this was seen to: several panels memoized catalog lookups without depending on both
// `libraryVersion` (server library updates) and `project.catalogExtensions` / `project.cableExtensions` (project
// layer updates), leaving UI pickers and asset lists stale until remount.
const initial = useApp.getState();

function publishLibrary(items: CatalogItem[], cables: CableType[] = []) {
  libraryCache.items = items.map((it) => ({ ...it, origin: 'library' as const }));
  libraryCache.cables = cables.map((c) => ({ ...c, origin: 'library' as const }));
  const state = useApp.getState();
  setActiveCatalog(resolveCatalog(state.project, libraryCache));
  useApp.setState({ libraryVersion: state.libraryVersion + 1 });
}

beforeEach(() => {
  const { project } = createReferenceProject({ pods: 1 });
  libraryCache.items = [];
  libraryCache.cables = [];
  setActiveCatalog(resolveCatalog(project, libraryCache));
  const analysis = analyzeProject(project);
  useApp.setState({
    ...initial,
    bootStatus: 'ready',
    projectLoading: null,
    serverOnline: false,
    uiLocale: 'en',
    project,
    hallId: project.halls[0].id,
    analysis,
    libraryVersion: 1,
    dirty: false,
  });
});

afterEach(() => {
  libraryCache.items = [];
  libraryCache.cables = [];
  setActiveCatalog(null);
  useApp.setState(initial);
});

describe('catalog UI memos stay current when library or project extensions change', () => {
  it('ArchitecturePanel shows a GPU rack added to project.catalogExtensions without remount', () => {
    const base = builtinCatalog().list().find((i) => i.category === 'gpu-rack' && (i.compute?.gpus ?? 0) > 0)!;
    const customRack: CatalogItem = { ...base, id: 'prj-custom-gpu', name: 'Project Custom GPU Rack', source: 'user', origin: undefined };
    const { container } = render(<ArchitecturePanel />);
    expect(container.querySelector(`option[value="${customRack.id}"]`)).toBeNull();

    act(() => {
      useApp.getState().update((d) => {
        d.catalogExtensions = [...(d.catalogExtensions ?? []), customRack];
      });
    });

    expect(container.querySelector(`option[value="${customRack.id}"]`)).not.toBeNull();
  });

  it('HydraulicsPanel discovers a CDU once its definition arrives in the server library', () => {
    const baseCdu = builtinCatalog().list().find((i) => i.category === 'cdu')!;
    const libCdu: CatalogItem = { ...baseCdu, id: 'lib-custom-cdu', name: 'Library Custom CDU', source: 'user', origin: undefined };
    // put an instance pointing at the library CDU before the library has loaded
    act(() => {
      const p: Project = structuredClone(useApp.getState().project);
      p.equipment = p.equipment.filter((e) => builtinCatalog().items.get(e.catalogId)?.category !== 'cdu');
      p.equipment.push({
        id: 'eq-lib-cdu',
        catalogId: libCdu.id,
        hallId: p.halls[0].id,
        tag: 'CDU-LIB-01',
        position: { x: 2, y: 2 },
        rotationDeg: 0,
        blanking: true,
      });
      useApp.setState({ project: p });
    });

    const { container } = render(<HydraulicsPanel />);
    // before library arrives, the CDU is unresolved so the checkbox is not rendered
    expect(container.querySelector('input[data-hydraulic-cdu="eq-lib-cdu"]')).toBeNull();

    // library arrives later (same project reference, libraryVersion bumps)
    act(() => { publishLibrary([libCdu]); });

    expect(container.querySelector('input[data-hydraulic-cdu="eq-lib-cdu"]')).not.toBeNull();
  });

  it('FacilityServicePlanning sees a library CDU once the server library loads', () => {
    const baseCdu = builtinCatalog().list().find((i) => i.category === 'cdu')!;
    const libCdu: CatalogItem = { ...baseCdu, id: 'lib-facility-cdu', name: 'Library Facility CDU', source: 'user', origin: undefined };
    act(() => {
      const p: Project = structuredClone(useApp.getState().project);
      p.equipment = p.equipment.filter((e) => builtinCatalog().items.get(e.catalogId)?.category !== 'cdu');
      p.equipment.push({
        id: 'eq-fac-cdu',
        catalogId: libCdu.id,
        hallId: p.halls[0].id,
        tag: 'CDU-FAC-01',
        position: { x: 2, y: 2 },
        rotationDeg: 0,
        blanking: true,
      });
      useApp.setState({ project: p });
    });

    const { container } = render(<FacilityServicePlanning />);
    const details = container.querySelector<HTMLDetailsElement>('[data-facility-service-planning]')!;
    expect(details.textContent).not.toContain('CDU-FAC-01');

    act(() => { publishLibrary([libCdu]); });

    expect(details.textContent).toContain('CDU-FAC-01');
  });

  it('CableWorkspace editor updates its cable type options when a cable is added to the library or project extensions', () => {
    const baseCable = builtinCatalog().cableList()[0];
    const libCable: CableType = { ...baseCable, id: 'lib-custom-cable', name: 'Library Custom 800G Cable', source: 'user', origin: undefined };
    const prjCable: CableType = { ...baseCable, id: 'prj-custom-cable', name: 'Project Custom 800G Cable', source: 'user', origin: undefined };

    const { container } = render(<CableWorkspace />);
    // select a cable row first so the detail section (with Add / Edit buttons) opens
    const rowBtn = container.querySelector('button.cable-select') as HTMLButtonElement | null;
    expect(rowBtn).not.toBeNull();
    act(() => { fireEvent.click(rowBtn!); });
    // open the CableEditor modal by clicking the New connection button
    const addBtn = [...container.querySelectorAll('.cable-detail button')].find((b) => /new connection|add|추가/i.test(b.textContent ?? ''));
    expect(addBtn).toBeDefined();
    act(() => { fireEvent.click(addBtn!); });
    const modal = container.querySelector('form.cable-modal');
    expect(modal).not.toBeNull();
    expect(modal!.querySelector(`option[value="${libCable.id}"]`)).toBeNull();
    expect(modal!.querySelector(`option[value="${prjCable.id}"]`)).toBeNull();

    // add a library cable while the modal stays open
    act(() => { publishLibrary([], [libCable]); });
    expect(modal!.querySelector(`option[value="${libCable.id}"]`)).not.toBeNull();

    // add a project cable extension while the modal stays open
    act(() => {
      useApp.getState().update((d) => {
        d.cableExtensions = [...(d.cableExtensions ?? []), prjCable];
      });
    });
    expect(modal!.querySelector(`option[value="${prjCable.id}"]`)).not.toBeNull();
  });
});
