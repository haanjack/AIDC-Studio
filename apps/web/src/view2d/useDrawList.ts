// r4 stream C: worker-backed draw lists for the 2D pane. One shared worker; the project + analysis are posted once per change
// (a generation number discards stale scenes); build requests are keyed so an unchanged request never rebuilds.
import { useEffect, useRef, useState } from 'react';
import type { CatalogLibrary, Project, ProjectAnalysis } from '@aidc/core';
import { libraryCache, useApp } from '../store/appStore.ts';
import type { BuildRequest, DrawlistWorkerRequest, DrawlistWorkerResponse, ExportSvgRequest, Scene2D } from './scene.ts';

let worker: Worker | null = null;
let gen = 0;
let postedProject: Project | null = null;
let postedAnalysis: ProjectAnalysis | null | undefined;
let postedLibraryVersion = -1;
const listeners = new Set<(m: DrawlistWorkerResponse) => void>();

function resetWorker(reason: string) {
  worker?.terminate();
  worker = null;
  postedProject = null;
  postedAnalysis = undefined;
  postedLibraryVersion = -1;
  const err: DrawlistWorkerResponse = { type: 'error', gen, key: '*', message: reason };
  for (const l of [...listeners]) l(err);
}

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./drawlist.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<DrawlistWorkerResponse>) => {
      for (const l of [...listeners]) l(ev.data);
    };
    worker.onerror = (ev) => resetWorker(ev.message || '2D drawlist worker failed');
    worker.onmessageerror = () => resetWorker('2D drawlist worker message error');
  }
  return worker;
}

function send(m: DrawlistWorkerRequest): boolean {
  try {
    getWorker().postMessage(m);
    return true;
  } catch (e) {
    resetWorker(e instanceof Error ? e.message : String(e));
    return false;
  }
}

/** Post the project + effective catalog library when they changed; returns true when synced. */
export function syncProject(project: Project, analysis: ProjectAnalysis | null, library: CatalogLibrary | null = libraryCache, libraryVersion = useApp.getState().libraryVersion): boolean {
  if (project !== postedProject || analysis !== postedAnalysis || libraryVersion !== postedLibraryVersion) {
    gen++;
    postedProject = project;
    postedAnalysis = analysis;
    postedLibraryVersion = libraryVersion;
    return send({ type: 'project', gen, project, analysis, library });
  }
  return true;
}

export interface DrawListState {
  scene: Scene2D | null;
  loading: boolean;
  error: string | null;
}

const projectIds = new WeakMap<Project, number>();
const analysisIds = new WeakMap<ProjectAnalysis, number>();
let refSeq = 0;
const idOf = <T extends object>(map: WeakMap<T, number>, obj: T | null): number => {
  if (!obj) return 0;
  let id = map.get(obj);
  if (id === undefined) { id = ++refSeq; map.set(obj, id); }
  return id;
};

/** Build (or reuse) the scene for a request. `req` null = nothing to show. */
export function useDrawList(project: Project, analysis: ProjectAnalysis | null, req: Omit<BuildRequest, 'type' | 'key'> | null): DrawListState {
  const [state, setState] = useState<DrawListState>({ scene: null, loading: false, error: null });
  const libraryVersion = useApp((s) => s.libraryVersion);
  const want = useRef<string>('');
  const key = req ? `${idOf(projectIds, project)}:${idOf(analysisIds, analysis)}:${libraryVersion}|${JSON.stringify(req)}` : '';
  useEffect(() => {
    const onMsg = (m: DrawlistWorkerResponse) => {
      if (m.type === 'scene' && m.scene.key === want.current && m.gen === gen) setState({ scene: m.scene, loading: false, error: null });
      else if (m.type === 'clearance' && m.key === want.current && m.gen === gen)
        setState((s) => (s.scene && s.scene.key === m.key ? { ...s, scene: { ...s.scene, clearance: m.clearance, auditPending: false, ms: { ...s.scene.ms, audit: m.auditMs } } } : s));
      else if (m.type === 'error' && (m.key === want.current || m.key === '*')) setState((s) => ({ ...s, loading: false, error: m.message }));
    };
    listeners.add(onMsg);
    return () => {
      listeners.delete(onMsg);
    };
  }, []);
  useEffect(() => {
    want.current = key;
    if (!req) {
      setState({ scene: null, loading: false, error: null });
      return;
    }
    setState((s) => ({ ...s, loading: true, error: null }));
    if (syncProject(project, analysis, libraryCache, libraryVersion)) {
      send({ type: 'build', key, ...req });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

let exportSeq = 0;
/** "Export current view" as SVG, built in the worker from the same draw list. */
export function exportSvgInWorker(project: Project, analysis: ProjectAnalysis | null, r: Omit<ExportSvgRequest, 'type' | 'key'>): Promise<string> {
  const key = `svg-${++exportSeq}`;
  return new Promise((resolve, reject) => {
    const onMsg = (m: DrawlistWorkerResponse) => {
      if (m.type === 'svg' && m.key === key) {
        listeners.delete(onMsg);
        resolve(m.svg);
      } else if (m.type === 'error' && (m.key === key || m.key === '*')) {
        listeners.delete(onMsg);
        reject(new Error(m.message));
      }
    };
    listeners.add(onMsg);
    if (syncProject(project, analysis, libraryCache, useApp.getState().libraryVersion)) {
      send({ type: 'export-svg', key, ...r });
    }
  });
}
