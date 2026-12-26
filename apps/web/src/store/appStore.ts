import {useRackDeviceFocus} from '../app/resourceNav.ts';
import { create } from 'zustand';
import {
  addHall as addHallToProject, analyzeProject, createReferenceProject, defaultSpinePlacement, duplicateHall as duplicateHallInProject, removeHall as removeHallFromProject, projectIdFor,
  renameHall as renameHallInProject, resolveCatalog, setActiveCatalog,
  type CatalogLibrary, type InferenceXBaseline, type GrowthPattern, type Locale, type NewHallOptions, type Project, type ProjectAnalysis, type SizingSuggestion,
  type ProjectLock, type ProjectVersion, type ProjectTemplateId, type GpuExampleId,
} from '@aidc/core';
import { detectUiLocale, type UiLocale } from '../i18n/locale.ts';
import { currentUiLocale, t as tUi } from '../i18n/index.ts';
import type { PowerScenario } from '@aidc/core';
import { normalizeLoadedProject, upgradeProject } from '@aidc/core';
import { hallThermalDrop, hallThermalRestore, withHallThermal } from './hallThermalUndo.ts';
import type { ThermalMetrics, ThermalOptions, ThermalResult, ThermalWorkerRequest, ThermalWorkerResponse } from '@aidc/thermal';
import { appendThermalSnapshot, thermalSnapshotFromResult, thermalContextKey, captureExperiment, canonicalJSON, type ExperimentInputs } from '@aidc/thermal';
import type { CameraMode, CameraPreset, ColorMode, ViewerApi, ViewerOverlays } from '../viewer/index.ts';
import { api, isConnectionError, type ProjectListItem, type TrashEntry } from '../app/api.ts';
import { equalProjectJson } from '../app/projectImport.ts';
import {
  listBrowserProjects, newSaveAttempt, pinOfflineProject, PROJECT_DRAFT_CHANGE, PROJECT_DRAFT_PREFIX, readCachedProject, readOfflineProject, readProjectDraft, readProjectDraftInfo,
  recoverProjectDraft, removeOfflineProject, settleProjectDraft, writeCachedProject, writeProjectDraft, type BrowserProjectSummary, type ProjectDraft,
} from '../app/projectDrafts.ts';
// v2-2 project management helpers (pure)
import { apiErrorInfo, pickFallbackProject } from '../app/projectMenu.ts';
import { resetHallViewCache } from '../app/hallViewCache.ts';
import { randomUuid } from '../app/session.ts';
import type { View2DState } from '../view2d/store.ts';
import { createView2dSlice, type View2DSlice } from '../view2d/store.ts';
import type { CameraPose } from '../viewer/types.ts';
import { mergeLibraries, type MergeOutcome } from '../app/libraryMerge.ts';

export type NavigationMode = 'detailed' | 'compact';

export type PageId = 'overview' | 'workload' | 'architecture' | 'site' | 'layout' | 'power' | 'network' | 'cooling' | 'simulation' | 'comparison' | 'cost' | 'schedule' | 'drawings' | 'docs' | 'catalog';
/** Application chrome theme. Drawing sheets and the 2D renderer keep their own paper/dark controls. */
export type AppTheme = 'dark' | 'light';
/** Single CameraPreset declaration lives in viewer/types.ts (S4); re-exported here for existing importers. */
export type { CameraPreset, CameraMode } from '../viewer/index.ts';

export const DEFAULT_VIEW_OVERLAYS: ViewerOverlays = {
  equipmentLeds: true,
  containment: false,
  ceiling: false,
  labels: true,
  cables: false,
  trays: false,
  thermal: { mode: 'off', axis: 'z', position: 1.2, opacity: 0.85, rangeC: [20, 45] },
  airflow: false,
  heatmapFloor: false,
};

export interface ThermalScenario {
  id: string;
  name: string;
  options: ThermalOptions;
  metrics: ThermalMetrics;
  at: string;
}

interface ThermalState {
  completed?: { inputs: ExperimentInputs; result: ThermalResult } | null;
  inputKey?: string | null;
  status: 'idle' | 'running' | 'done' | 'error' | 'cancelled';
  jobId: string | null;
  options: ThermalOptions;
  history: { step: number; residual: number; maxInletC: number }[];
  metrics: ThermalMetrics | null;
  result: ThermalResult | null;
  error: string | null;
  scenarios: ThermalScenario[];
}


interface HallWorkspace {
  selection: string[];
  cameraPreset: CameraPreset;
  cameraMode: CameraMode;
  view: Pick<View2DState, 'mode' | 'split' | 'activeCutId' | 'elevation' | 'depth'>;
}

export type AnalysisFocus = { equipmentId: string; view?: 'front' } | { pose: Partial<CameraPose> };

interface ProjectSaveOrigin {
  baseRevision: string | null;
  savedAttempt?: string;
  pendingCreation?: true;
  saveReceipts?: readonly string[];
}

export interface AppState {
  benchmarkBaseline?: InferenceXBaseline;
  benchmarkRevision?: string;
  benchmarkImportAvailable: boolean;
  bootStatus:'loading'|'ready';
  projectLoading:{id:string;name:string}|null;
  linkedProjectMissing: boolean;
  analysisPending:boolean;
  project: Project;
  past: Project[];
  future: Project[];
  dirty: boolean;
  savedAt: string | null;
  saveStatus: 'idle' | 'editing' | 'browser' | 'failed';
  /** The revision and draft loaded in this tab. Other tabs cannot advance this revision. */
  saveOrigin: ProjectSaveOrigin;
  serverOnline: boolean;
  analysis: ProjectAnalysis | null;
  analysisError: string | null;
  analysisMs: number;
  hallId: string;
  hallWorkspaces: Record<string, HallWorkspace>;
  page: PageId;
  selection: string[];
  editMode: boolean;
  overlays: ViewerOverlays;
  colorMode: ColorMode;
  cameraPreset: CameraPreset;
  cameraNonce: number;
  /** S4 fly camera (PROPOSAL-v2 §3.9): 'orbit' | 'fly' */
  cameraMode: CameraMode;
  panelWide: boolean;
  analysis3dOpen: boolean;
  analysisFocus: AnalysisFocus | null;
  viewerApi: ViewerApi | null;
  thermal: ThermalState;
  toast: { id: number; kind: 'info' | 'error' | 'ok'; text: string } | null;
  /** S1 fit-to-space preview: a scratch project shown in the 3D viewer instead of `project` (null = none) */
  previewProject: Project | null;
  previewAnalysis: ProjectAnalysis | null;
  projects: ProjectListItem[];
  browserCopies: ProjectListItem[];
  browserProjects: BrowserProjectSummary[];

  init(linkedId?: string, invalidLink?: boolean): Promise<void>;
  refreshProjects(): Promise<void>;
  /** `skipSave`: do not flush the current project first (it was deleted) */
  openProject(id: string, opts?: { skipSave?: boolean; name?: string; browser?: 'offline' | 'draft'; loaded?: Project }): Promise<void>;
  /** Stops the project open that is in progress; whatever was open before it stays. */
  cancelProjectOpen(): void;
  pinBrowserProject(id: string): Promise<ProjectActionResult>;
  removeBrowserProject(entry: BrowserProjectSummary): Promise<ProjectActionResult>;
  // ── v2-2 project management (apps/web/src/ui/ProjectMenu.tsx) ──
  /** the server supports recoverable deletes + name rules (health feature 'project-trash'); false offline / on an older server */
  projectAdmin: boolean;
  /** the server supports the project storage settings (health feature 'data-dir-settings', GET/PUT /api/settings/data-dir) */
  dataDirSettings: boolean;
  /** welcome/home screen: shown on first visit (nothing to restore) and via the brand button — project stays loaded underneath */
  atHome: boolean;
  /** a project was loaded in this session, so what sits under the home screen is the user's workspace and not the built-in default */
  workspaceOpened: boolean;
  /** recently deleted projects (server trash) */
  trash: TrashEntry[];
  refreshTrash(): Promise<void>;
  /** backlog T3 (8): permanently delete every trash entry, or entries deleted more than `olderThanDays` days ago */
  purgeTrash(olderThanDays?: number): Promise<{ ok: true; removed: number } | { ok: false; message: string }>;
  /** create from a template (or a copy of the current project) and open it */
  newProject(opts: { name: string; template: ProjectTemplateId; gpuExampleId?: GpuExampleId; gpuCount?: number; preset?: string; hallName?: string }): Promise<ProjectActionResult>;
  recentProjectIds: string[];
  /** copy the CURRENT in-memory project with these overrides into a new project and open it; the original is not changed */
  saveAsNewProject(opts: { name: string; client?: string; description?: string; siteName?: string; siteLocation?: string }): Promise<ProjectActionResult>;
  /** move a project to the server trash; when it is the open project, open the most recently saved remaining one */
  deleteProject(id: string): Promise<ProjectActionResult>;
  /** restore a trash entry and open it */
  restoreProject(entry: string): Promise<ProjectActionResult>;
  /** the open project was deleted elsewhere (404 on save / gone from the list) → toast + switch */
  handleProjectGone(id: string): Promise<void>;
  /** false when the edit was blocked (read-only while someone else holds the edit lock) */
  update(mutator: (draft: Project) => void, opts?: { history?: boolean; restoredRevision?: string }): boolean;
  replaceProject(p: Project, opts?: { draft?: ProjectDraft; saveOrigin?: ProjectSaveOrigin }): void;
  undo(): void;
  redo(): void;
  runAnalysis(): void;
  save(mode?: 'manual'): Promise<void>;
  setPage(p: PageId): void;
  setHall(id: string): void;
  select(id: string | null, additive?: boolean): void;
  setSelection(ids: string[]): void;
  setEditMode(v: boolean): void;
  setOverlays(patch: Partial<ViewerOverlays>): void;
  setThermalOverlay(patch: Partial<ViewerOverlays['thermal']>): void;
  setColorMode(m: ColorMode): void;
  setCamera(p: CameraPreset): void;
  setCameraMode(m: CameraMode): void;
  setPanelWide(v: boolean): void;
  openAnalysis3D(options?: { split?: boolean; focus?: AnalysisFocus }): void;
  closeAnalysis3D(): void;
  setViewerApi(api: ViewerApi | null): void;
  setThermalOptions(patch: Partial<ThermalOptions>): void;
  startThermal(): void;
  cancelThermal(): void;
  saveThermalScenario(name: string): void;
  removeThermalScenario(id: string): void;
  notify(text: string, kind?: 'info' | 'error' | 'ok'): void;
  setHome(atHome: boolean): void;
  /** Create an independent copy, or restore a previously reviewed server revision from a project file. */
  importProject(project: Project, options: { name: string } | { revision: string }): Promise<ProjectActionResult>;
  setPreviewProject(p: Project | null, analysis?: ProjectAnalysis | null): void;
  // v2 project fields (DECISIONS-v2 #1, #10)
  /** deliverable language written to project.locale (default 'en') */
  setLocale(locale: Locale): void;
  /** build-out pattern written to project.growth (default 'phased') */
  setGrowth(growth: GrowthPattern): void;
  // S3: server-global catalog library
  /** bumps whenever `libraryCache` changes so catalog consumers re-render */
  libraryVersion: number;
  /** load the library (localStorage cache first, then GET /api/catalog/custom) and re-activate the catalog */
  loadLibrary(): Promise<void>;
  /** replace the library: PUT /api/catalog/custom when online, always cached in localStorage; re-activates + re-analyses.
   *  Offline saves mark the cache dirty and are pushed to the server by the next online `loadLibrary()` (never overwritten). */
  saveLibrary(lib: CatalogLibrary): Promise<boolean>;
  /** true when the browser cache holds library edits the server has not received yet */
  libraryDirty: boolean;
  /** replace the current server project with a fresh reference-hall template under the same id */
  resetProjectToTemplate(template: 'reference'): Promise<void>;
  // S2: workload-first sizing (WorkloadPanel '규모 산정' → LayoutPanel picks it up; not persisted in the project)
  sizingSuggestion: SizingSuggestion | null;
  setSizingSuggestion(s: SizingSuggestion | null): void;
  // ── v2 2차 contract placeholders ──
  /** T5: page panel collapsed (nav rail stays); persisted in localStorage['aidc:panelCollapsed'] */
  panelCollapsed: boolean;
  setPanelCollapsed(v: boolean): void;
  togglePanelCollapsed(): void;
  /** Application chrome theme; persisted per browser and independent of project data. */
  theme: AppTheme;
  setTheme(theme: AppTheme): void;
  /** Navigation labels and explanations; a browser preference, independent of project data. */
  navigationMode: NavigationMode;
  setNavigationMode(mode: NavigationMode): void;
  /** Catalog asks Platform & design units to preselect this GPU rack asset. */
  pendingArchitectureRackId: string | null;
  setPendingArchitectureRackId(id: string | null): void;
  /** Compute platform & design units asks Layout to open with one coherent template/platform/unit selection. */
  pendingGeneratorSetup: { templateId: string; platformId: string; pods: number; template?:import('@aidc/core').PodTemplate; services?:import('@aidc/core').ServicesRow; scaleOutTopology?:Project['network']['scaleOut']['topology'] } | null;
  setPendingGeneratorSetup(setup: AppState['pendingGeneratorSetup']): void;
  /** T5 → T1: catalog save card asks 배치 > 장비 추가 to preselect this catalog id (LayoutPanel consumes and clears it) */
  pendingAddCatalogId: string | null;
  setPendingAddCatalogId(id: string | null): void;
  /** T8: UI language (independent of project.locale, the deliverable language); default from navigator.language */
  uiLocale: UiLocale;
  setUiLocale(l: UiLocale): void;
  /** T8: LLM assistant drawer */
  assistantOpen: boolean;
  setAssistantOpen(v: boolean): void;
  /** T8: advisory project lock held by someone (null = none / unknown) */
  projectLock: ProjectLock | null;
  setProjectLock(l: ProjectLock | null): void;
  /** T8: saved version history of the current project */
  versions: ProjectVersion[];
  setVersions(v: ProjectVersion[]): void;
  /** T3: active power-plane scenario (null = normal state from analysis.power.paths) */
  powerScenario: PowerScenario | null;
  setPowerScenario(s: PowerScenario | null): void;
  /** T3: ids (busway circuits / busways / racks) highlighted in the 3D power overlay */
  powerHighlight: string[];
  setPowerHighlight(ids: string[]): void;
  // halls lifecycle (pure helpers in core layout/halls.ts; undoable through update; blocked read-only)
  /** new empty hall beside the others; returns its id (null when blocked) and selects it */
  addHall(opts?: NewHallOptions): string | null;
  renameHall(id: string, name: string): boolean;
  /** copy a hall (empty or with its layout); returns the new id and selects it */
  duplicateHall(id: string, withLayout: boolean): string | null;
  /** remove a hall with its equipment and references (never the last hall); drops that hall's thermal result / scenarios */
  removeHall(id: string): boolean;
  /** r4 stream C: in-app 2D view state + actions (view2d/store.ts; C → D hand-off `view2d.open`) */
  view2d: View2DSlice;
}

/** Effective locale of a project (v1 projects or invalid values → 'en'). */
export const projectLocale = (p: Project): Locale => (p.locale === 'ko' ? 'ko' : 'en');
/** Effective growth pattern of a project (v1 projects have no field → 'phased'). */
export const projectGrowth = (p: Project): GrowthPattern => p.growth ?? 'phased';

/**
 * Server/global catalog library cache (stream S3 fills it from GET /api/catalog). Empty placeholder for now;
 * `activateCatalog` publishes builtin ∪ library ∪ project.catalogExtensions so the viewer, panels and the
 * synchronous analysis all resolve the same ids.
 */
export const libraryCache: CatalogLibrary = { items: [], cables: [] };
function activateCatalog(p: Project) {
  setActiveCatalog(resolveCatalog(p, libraryCache));
}
const LIBRARY_KEY = 'aidc:catalogLibrary';
const LIBRARY_DIRTY_KEY = 'aidc:catalogLibraryDirty';
/** What this browser had before its offline edits: kept while they are dirty, to merge them with the server's library when they are pushed. */
const LIBRARY_BASE_KEY = 'aidc:catalogLibraryBase';
/** The library as kept in the browser, with the revision of the server's library it came from. */
type CachedLibrary = CatalogLibrary & { revision?: string };
/**
 * The revision of the server's library that the one here came from (GET /api/catalog/custom). A save is made on it (If-Match):
 * the server refuses it — 412, with the library as it is — when that is no longer current, and the two are merged (putLibraryMerged).
 * Undefined: not known, and the save is made without a condition.
 */
let libraryRevision: string | undefined;
const cacheText = (): string => JSON.stringify({ items: libraryCache.items, cables: libraryCache.cables, ...(libraryRevision ? { revision: libraryRevision } : {}) });
/** Monotonic counter ordering loadLibrary()/saveLibrary() so a stale response never overwrites a newer library. */
let librarySeq = 0;
/** S3: replace the cache contents in place (the object identity is shared with activateCatalog). */
function setLibraryCache(lib: CatalogLibrary) {
  libraryCache.items = (lib.items ?? []).map((it) => ({ ...it, origin: 'library' as const }));
  libraryCache.cables = (lib.cables ?? []).map((c) => ({ ...c, origin: 'library' as const }));
}

const PANEL_COLLAPSED_KEY = 'aidc:panelCollapsed';
const THEME_KEY = 'aidc:theme';
const NAVIGATION_MODE_KEY = 'aidc:navigationMode';
const UI_LOCALE_KEY = 'aidc:uiLocale';
const LAST_ID_KEY = 'aidc:lastProjectId';
const RECENT_IDS_KEY = 'aidc:recentProjectIds';
const readRecentProjectIds=()=>safeLocal(()=>{
  const ids:unknown=JSON.parse(localStorage.getItem(RECENT_IDS_KEY)??'[]');
  return Array.isArray(ids)?ids.filter((id):id is string=>typeof id==='string').slice(0,8):[];
},[] as string[]);
const recordRecentProject=(id:string,previous:string[])=>{
  const ids=[id,...previous.filter(other=>other!==id)].slice(0,8);
  safeLocal(()=>localStorage.setItem(RECENT_IDS_KEY,JSON.stringify(ids)),undefined);
  return ids;
};
const HISTORY_LIMIT = 60;

// backlog T3 (7): the removed hall's thermal result / scenarios belong to the undo snapshot — store/hallThermalUndo.ts


let analysisTimer: ReturnType<typeof setTimeout> | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
interface PendingProjectSave {
  project: Project;
  publish: boolean;
  /** Whether anything of the project was not on the server when the save began. */
  changed: boolean;
  origin: ProjectSaveOrigin;
  task: Promise<void>;
  draftQueue: Promise<void>;
  stagedProject?: Project;
}
const pendingSaves = new Map<string, PendingProjectSave>();
let browserCopyListRevision = 0;

async function refreshBrowserCopies(): Promise<void> {
  const revision = ++browserCopyListRevision;
  const browserProjects = await listBrowserProjects();
  if (revision === browserCopyListRevision) useApp.setState({ browserProjects, browserCopies: browserProjects.filter(entry => entry.kind === 'copy') });
}

async function recoverBrowserProject(project: Project, attempt?: string): Promise<ProjectDraft | undefined> {
  const draft = await recoverProjectDraft(project, attempt, tUi('project.recoveryCopy'));
  if (draft) await refreshBrowserCopies();
  return draft;
}

function queueDraftOperation<T>(save: PendingProjectSave, work: () => Promise<T>): Promise<T> {
  const task = save.draftQueue.then(work);
  save.draftQueue = task.then(() => undefined, () => undefined);
  return task;
}

/** Persist edits independently of the request currently using this project's server revision. */
function stageProjectDraft(save: PendingProjectSave, receipt?: string, newerEdit = false): Promise<string | undefined> {
  return queueDraftOperation(save, async () => {
    const state = useApp.getState();
    const origin = save.origin;
    if (state.saveOrigin !== origin || (newerEdit && !state.dirty)) return;
    const project = newerEdit ? state.project : save.project;
    if (save.stagedProject === project && !receipt) return origin.savedAttempt;
    const saveReceipts = receipt ? [...(origin.saveReceipts ?? []), receipt] : origin.saveReceipts;
    const stored = await writeProjectDraft(project, origin.baseRevision, {
      previousAttempt: origin.savedAttempt, pendingCreation: origin.pendingCreation, recoveryLabel: tUi('project.recoveryCopy'), saveReceipts,
    });
    if (stored) {
      save.stagedProject = project;
      save.origin = { ...origin, savedAttempt: stored.draft.savedAttempt, saveReceipts };
      if (useApp.getState().saveOrigin === origin) useApp.setState({ saveOrigin: save.origin });
      void refreshBrowserCopies();
    }
    const current = useApp.getState();
    if (newerEdit && current.saveOrigin === save.origin && current.project === project) {
      useApp.setState({ saveStatus: stored ? 'browser' : 'failed' });
    }
    return stored?.draft.savedAttempt;
  });
}
/** re-analyse soon and autosave after 1.5 s of quiet — shared by update, undo and redo (fix v2 2차: undo / redo never saved) */
function scheduleSave(get: () => AppState, skipAnalysis = false) {
  clearTimeout(analysisTimer);
  if (!skipAnalysis) analysisTimer = setTimeout(() => get().runAnalysis(), 120);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void get().save(), 1500);
}
let worker: Worker | null = null;
let initStarted = false;
/** How long start-up waits for the first project list; past it the start screen comes up with what it has. */
const FIRST_PROJECT_LIST_WAIT_MS = 4000;
let baselineRevision: string | undefined;
let baselineSync: Promise<void> | undefined;

function refreshBenchmarkBaseline(): Promise<void> | undefined {
  if (baselineSync || !useApp.getState().serverOnline) return baselineSync;
  baselineSync = api.syncInferenceXBaseline(baselineRevision).then(({ revision, baseline }) => {
    baselineRevision = revision;
    if (!baseline) return;
    const next = Object.keys(baseline.datasets).length ? baseline : undefined;
    if (!next && !useApp.getState().benchmarkBaseline) return;
    useApp.setState({ benchmarkBaseline: next, benchmarkRevision: next ? revision : undefined });
    useApp.getState().runAnalysis();
  }).catch(() => {
    // A connection failure leaves the current snapshot usable until the next check.
  }).finally(() => { baselineSync = undefined; });
  return baselineSync;
}

export async function syncImportedBenchmarkBaseline(): Promise<void> {
  await baselineSync;
  await refreshBenchmarkBaseline();
}

async function serverFeatures() {
  const features = await api.features();
  return {
    projectAdmin: features.includes('project-trash'),
    dataDirSettings: features.includes('data-dir-settings'),
    benchmarkImportAvailable: features.includes('inferencex-baseline-import'),
  };
}

let baselineTimer: number | null = null;
function startBaselinePolling() {
  if (typeof window === 'undefined' || baselineTimer !== null) return;
  baselineTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible') refreshBenchmarkBaseline();
  }, 15_000);
}

let reconnecting: Promise<boolean> | undefined;
function reconnectServer(): Promise<boolean> {
  if (useApp.getState().serverOnline) return Promise.resolve(true);
  reconnecting ??= (async () => {
    if (!await api.health()) return false;
    useApp.setState({ ...await serverFeatures(), serverOnline: true });
    void useApp.getState().refreshProjects();
    void useApp.getState().loadLibrary();
    refreshBenchmarkBaseline();
    startBaselinePolling();
    return true;
  })().finally(() => { reconnecting = undefined; });
  return reconnecting;
}
let projectOpenRevision=0;
let projectOpenAbort:AbortController|undefined;
let analysisRevision=0;
let analysisWorker:Worker|null=null;

// ─────────── v2-2 project management ───────────
export type ProjectActionResult = { ok: true; id?: string } | { ok: false; code?: string; message: string; suggestion?: string; holder?: string };
/** a create / delete / restore is switching projects — list polling must not treat the old id as "deleted elsewhere" */
let projectOpBusy = false;
/** Set by resetProjectToTemplate: the next server save replaces the whole design, and the server keeps what it replaces. */
let saveBefore: 'template-reset' | undefined;
/** hall that was on screen when an action added a hall and switched to it (snapshot → hall): undoing it goes back there */
const hallBeforeSwitch = new WeakMap<Project, string>();
let goneHandling = false;
function projectAdminBlocked(get: () => AppState): ProjectActionResult | null {
  if (!get().serverOnline) return { ok: false, code: 'offline', message: tUi('project.offlineTitle') };
  if (!get().projectAdmin) return { ok: false, code: 'unsupported', message: tUi('project.unsupportedTitle') };
  return null;
}
function projectActionError(e: unknown): ProjectActionResult {
  const info = apiErrorInfo(e);
  const message = info.code === 'invalid-import' && info.field
    ? info.field === '$' ? tUi('docs.project.notProject') : tUi('project.import.invalidField', { field: info.field })
    : info.message;
  return { ok: false, code: info.code, message, suggestion: info.suggestion, holder: info.holder };
}

function samePublishedCopy(draft: Project, saved: Project): boolean {
  const comparable = ({ updatedAt, name, planning = { mode: 'reference' }, ...design }: Project) => ({ ...design, planning });
  return draft.createdAt === saved.createdAt && equalProjectJson(comparable(draft), comparable(saved));
}

function safeLocal<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

// A separate CFD study may override supply air. Follow undo/redo only while it tracks the design.
function followSupplyAir(app: AppState, previous: Project, next: Project) {
  if (previous.cooling.supplyAirC !== next.cooling.supplyAirC &&
      app.thermal.options.supplyAirC === previous.cooling.supplyAirC) {
    app.setThermalOptions({ supplyAirC: next.cooling.supplyAirC });
  }
}

function defaultThermalOptions(project: Project, hallId: string): ThermalOptions {
  const hall = project.halls.find((h) => h.id === hallId);
  const hasReturnPlenum = (hall?.ceilingPlenumHeight ?? 0) > 0;
  return {
    hallId,
    cellSize: 0.3,
    loadFactor: 1,
    supplyAirC: project.cooling.supplyAirC,
    maxSteps: 600,
    tolerance: 0.01,
    includePlenum: hasReturnPlenum,
    coolerReturn: hasReturnPlenum ? 'plenum' : 'top',
    overrides: { containment: 'as-designed' },
  };
}

/**
 * T8 collaboration hooks (set by app/collab.ts; no import cycle): `beforeEdit` returns false to block update/undo/redo
 * while another person holds the project lock; `onSaveError` returns true when it handled a save failure (412 / 423).
 */
export const storeHooks: { isReadOnly?: () => boolean; beforeEdit?: () => boolean; onSaveError?: (e: Error, p: Project, attempt?: string, changed?: boolean) => boolean } = {};

/** Projects that replaced another without a design change (a CFD snapshot stored back, the document language): newer → replaced. */
const derivedFrom = new WeakMap<Project, Project>();

/**
 * Whether `project` is `source`, or replaced it without a design change. Studies keep the project they started from and
 * compare by identity; a record the app stores back into the project (update with `history: false`) must not count as a
 * design change and end them. Any real edit produces a project that is not in the chain.
 */
export function isDesignOf(project: Project, source: Project | null): boolean {
  if (!source) return false;
  for (let p: Project | undefined = project; p; p = derivedFrom.get(p)) if (p === source) return true;
  return false;
}

/**
 * Put a library to the server, made on `revision` — the revision of the library this one was edited from. The server refuses
 * (412) a save made on a revision that is no longer current, and sends the library as it is: the two are merged with what this
 * browser had before (`base`, when it is known; libraryMerge.ts) and that is saved once more, on the server's revision. A
 * second refusal — changed again in the meantime — is thrown to the caller.
 *
 * Measured before there was a condition on a save: two people each added an entry to the same library; the later save, made
 * whole, took the other's away — and neither was told.
 */
async function putLibraryMerged(mine: Required<CatalogLibrary>, base: CatalogLibrary | null, revision: string | undefined, projectId: string): Promise<{ saved: CatalogLibrary & { revision?: string }; outcome: MergeOutcome }> {
  let sent: Required<CatalogLibrary> = mine;
  let outcome: MergeOutcome = { kept: 0, conflicts: [] };
  for (let attempt = 0; ; attempt++) {
    try {
      const saved = await api.putCatalogLibrary(sent, projectId, revision);
      return { saved, outcome };
    } catch (e) {
      const err = e as { status?: number; body?: { revision?: unknown; items?: CatalogLibrary['items']; cables?: CatalogLibrary['cables'] } };
      const current = err.body;
      if (err.status !== 412 || attempt > 0 || typeof current?.revision !== 'string') throw e;
      const merged = mergeLibraries(base, sent, { items: current.items ?? [], cables: current.cables ?? [] });
      sent = merged.library;
      outcome = merged.outcome;
      revision = current.revision;
    }
  }
}
const libraryChanged = (e: unknown): boolean => (e as { status?: number } | null)?.status === 412;
/** What became of a save that had to be merged with the library as the server had it. */
function sayMerged(notify: (text: string, kind?: 'info' | 'error' | 'ok') => void, outcome: MergeOutcome) {
  const names = outcome.conflicts.slice(0, 5).join(', ') + (outcome.conflicts.length > 5 ? ' …' : '');
  if (outcome.kept && outcome.conflicts.length) notify(tUi('shell.toast.libraryKeptConflict', { n: outcome.kept, names }), 'info');
  else if (outcome.kept) notify(tUi('shell.toast.libraryKept', { n: outcome.kept }), 'info');
  else if (outcome.conflicts.length) notify(tUi('shell.toast.libraryConflict', { names }), 'info');
}

const initial = createReferenceProject().project;
activateCatalog(initial);

export const useApp = create<AppState>((set, get) => ({
  bootStatus:'loading',projectLoading:null,linkedProjectMissing:false,analysisPending:false,
  project: initial,
  past: [],
  future: [],
  dirty: false,
  savedAt: null,
  saveStatus: 'idle',
  saveOrigin: { baseRevision: null },
  serverOnline: false,
  analysis: null,
  analysisError: null,
  analysisMs: 0,
  hallId: initial.halls[0].id,
  hallWorkspaces: {},
  page: 'overview',
  view2d: createView2dSlice(set as unknown as Parameters<typeof createView2dSlice>[0], get as unknown as Parameters<typeof createView2dSlice>[1]),
  selection: [],
  editMode: false,
  overlays: DEFAULT_VIEW_OVERLAYS,
  colorMode: 'realistic',
  cameraPreset: 'iso',
  cameraNonce: 0,
  cameraMode: 'orbit',
  panelWide: true,
  analysis3dOpen: false,
  analysisFocus: null,
  viewerApi: null,
  thermal: {
    status: 'idle',
    jobId: null,
    options: defaultThermalOptions(initial, initial.halls[0].id),
    history: [],
    metrics: null,
    result: null,
    error: null,
    scenarios: [],
  },
  toast: null,
  previewProject: null,
  previewAnalysis: null,
  projects: [],
  browserCopies: [],
  browserProjects: [],
  recentProjectIds: readRecentProjectIds(),
  projectAdmin: false,
  benchmarkImportAvailable: false,
  dataDirSettings: false,
  atHome: false,
  workspaceOpened: false,
  trash: [],

  async refreshProjects() {
    if (!get().serverOnline) return;
    try {
      const prev = get().projects;
      const list = await api.listProjects();
      set({ projects: list });
      // v2-2: the open project vanished from the server list → another client deleted it
      const cur = get().project.id;
      if (get().projectAdmin && !projectOpBusy && !get().projectLoading && prev.some((p) => p.id === cur) && !list.some((p) => p.id === cur)) void get().handleProjectGone(cur);
    } catch {
      /* keep the previous list */
    }
    void get().refreshTrash();
  },

  async openProject(id, opts) {
    const revision=++projectOpenRevision;
    projectOpenAbort?.abort();projectOpenAbort=new AbortController();
    // "Already open" only when the in-memory copy is the saved one: its base revision is known, it is being created, or there is
    // no server to read. The built-in start project shares its id with the copy the server seeds; on a first visit it sits under
    // Home with no base revision, and saving it was impossible (a PUT needs If-Match with that revision) — so the same id is then
    // opened like any other project and the server copy is read.
    const origin = get().saveOrigin;
    const inMemoryIsTheSavedCopy = origin.baseRevision !== null || !!origin.pendingCreation || !get().serverOnline;
    if (id === get().project.id && inMemoryIsTheSavedCopy && !get().linkedProjectMissing && !opts?.browser && !opts?.loaded) {
      set({ atHome: false,projectLoading:null,recentProjectIds:recordRecentProject(id,get().recentProjectIds) });
      return;
    }
    const name = opts?.loaded?.name ?? opts?.name ?? get().browserCopies.find(p => p.id === id)?.name ?? get().projects.find(p => p.id === id)?.name ?? id;
    set({ projectLoading: { id, name }, analysis3dOpen: false });
    try {
      let draft = opts?.browser === 'offline' ? undefined : await readProjectDraft(id);
      if (revision !== projectOpenRevision) return;
      let p: Project | null | undefined = opts?.loaded;
      if (opts?.browser) p = opts.browser === 'offline' ? await readOfflineProject(id) : draft?.project;
      else if (!p && (draft?.pendingCreation || !get().serverOnline)) p = draft?.project ?? await readCachedProject(id);
      if (!p && !opts?.browser) {
        try { p = await api.getProject(id, projectOpenAbort.signal); }
        catch (error) {
          if (revision !== projectOpenRevision) return;
          if (apiErrorInfo(error).status === 404 && draft) {
            const recovered = await recoverBrowserProject(draft.project, draft.savedAttempt);
            if (recovered) {
              draft = recovered;
              get().notify(tUi('project.browser.recovered', { name: recovered.project.name }), 'info');
            }
            p = draft.project;
          } else if (isConnectionError(error)) {
            set({ serverOnline: false });
            p = draft?.project ?? await readCachedProject(id);
          }
          if (!p) throw error;
        }
      }
      if (!p) throw new Error(tUi('project.browser.unavailable'));
      if(revision!==projectOpenRevision)return;
      // v2-2: flush only real edits (a clean read-only project would otherwise PUT → 423 → conflict copy); never a deleted project
      if (!opts?.skipSave && get().dirty) await get().save();
      if(revision!==projectOpenRevision)return;
      if (!opts?.skipSave && get().dirty && get().saveStatus !== 'browser') throw new Error(tUi('shell.loading.saveRequired'));
      get().replaceProject(p, { draft });
      void get().refreshProjects();
    } catch (e) {
      if(revision!==projectOpenRevision)return;
      get().notify(tUi('shell.toast.openFailed', { msg: (e as Error).message }), 'error');
    } finally {
      if(revision===projectOpenRevision)set({projectLoading:null});
    }
  },

  cancelProjectOpen() {
    if (!get().projectLoading) return;
    // The next revision makes the in-flight open drop its result; the abort only saves the work.
    ++projectOpenRevision;projectOpenAbort?.abort();
    set({projectLoading:null});
  },

  async init(linkedId, invalidLink) {
    if (initStarted) return; // StrictMode double-invokes effects in dev
    initStarted = true;
    const [online] = await Promise.all([api.health(), refreshBrowserCopies()]);
    set({ serverOnline: online });
    if (online) {
      refreshBenchmarkBaseline();
      startBaselinePolling();
      set(await serverFeatures());
    }
    // The start screen is laid out by what there is to reopen, so the first list is part of starting up. It is read in
    // parallel with the project to restore (below) and waited for before the screen comes up: read later, every visit of a
    // returning user would come up as a first run and rearrange the moment the list arrived.
    const firstList = online ? Promise.race([
      get().refreshProjects(),
      new Promise<void>((resolve) => setTimeout(resolve, FIRST_PROJECT_LIST_WAIT_MS)),
    ]) : null;
    void get().loadLibrary();
    let project: Project | null = null;
    const requestedId = invalidLink ? null : linkedId ?? safeLocal(() => localStorage.getItem(LAST_ID_KEY), null);
    let draft = requestedId ? await readProjectDraft(requestedId) : undefined;
    const localProject = async () => {
      if (draft) return draft.project;
      return readCachedProject(requestedId ?? undefined);
    };
    if (!invalidLink && draft?.pendingCreation) project = draft.project;
    else if (!invalidLink && online) {
      try {
        if (requestedId) project = await api.getProject(requestedId);
      } catch (e) {
        if (apiErrorInfo(e).status === 404 && draft) {
          const recovered = await recoverBrowserProject(draft.project, draft.savedAttempt);
          if (recovered) {
            draft = recovered;
            get().notify(tUi('project.browser.recovered', { name: recovered.project.name }), 'info');
          }
          project = draft.project;
        } else if (apiErrorInfo(e).status !== 404) {
          project = await localProject();
          get().notify(tUi('shell.toast.serverLoadFailed', { msg: (e as Error).message }), 'error');
        }
      }
    } else if (!invalidLink) project = await localProject();
    if (project) get().replaceProject(project, { draft });
    else {
      set({ atHome: true, linkedProjectMissing: !!linkedId || !!invalidLink });
      get().runAnalysis();
    }
    await firstList;
    set({bootStatus:'ready'});
  },

  replaceProject(loaded, opts) {
    ++projectOpenRevision;projectOpenAbort?.abort();
    ++analysisRevision;analysisWorker?.terminate();analysisWorker=null;
    clearTimeout(analysisTimer);clearTimeout(saveTimer);
    worker?.terminate(); worker = null;
    resetHallViewCache();
    // finish v2 2차: drop derived records of halls that no longer exist (normalised in memory; the file changes only on the next save)
    // stream A (P1): canonical template ids / enums + inferred standards profile (pure, idempotent)
    const draft = opts?.draft;
    const saveOrigin = draft
      ? { baseRevision: draft.baseRevision, savedAttempt: draft.savedAttempt, pendingCreation: draft.pendingCreation, saveReceipts: draft.saveReceipts }
      : opts?.saveOrigin ?? { baseRevision: loaded.updatedAt };
    const normalized = normalizeLoadedProject(upgradeProject(draft?.project ?? loaded));
    const p = normalized.planning ? normalized : {...normalized,planning:{mode:'reference' as const}};
    const hallId = p.halls.find((h) => h.id === get().hallId)?.id ?? p.halls[0]?.id ?? '';
    safeLocal(() => localStorage.setItem(LAST_ID_KEY, p.id), undefined);
    activateCatalog(p);
    set({
      project: p,
      // the sections are the project's (hall ids are unique only within a project): those of the project left are put away, this one's taken out
      view2d: get().view2d.forProject(p.id, hallId),
      recentProjectIds:recordRecentProject(p.id,get().recentProjectIds),
      projectLoading:null,linkedProjectMissing:false,analysis:null,analysisPending:false,analysisError:null,
      hallWorkspaces: {},
      analysis3dOpen: false,
      analysisFocus: null,
      viewerApi: null,
      previewProject: null,
      previewAnalysis: null,
      past: [],
      future: [],
      dirty: !!draft || !!opts?.saveOrigin,
      savedAt: null,
      saveStatus: draft ? 'browser' : opts?.saveOrigin ? 'editing' : 'idle',
      saveOrigin,
      hallId,
      selection: [],
      atHome: false, // any project replacement leaves the welcome screen
      workspaceOpened: true,
      thermal: { ...get().thermal, status: 'idle', jobId: null, inputKey: null, completed: null, result: null, metrics: null, history: [], error: null, scenarios: [], options: defaultThermalOptions(p, hallId) },
    });
    get().runAnalysis();
  },

  setHome(atHome) {
    set({ atHome });
  },

  async pinBrowserProject(id) {
    if (!get().serverOnline) return { ok: false, message: tUi('project.offlineTitle') };
    try {
      const project = await api.inspectProject(id);
      if (!await pinOfflineProject(project)) return { ok: false, message: tUi('project.import.noBrowserStorage') };
      await refreshBrowserCopies();
      return { ok: true, id };
    } catch (error) { return projectActionError(error); }
  },

  async removeBrowserProject(entry) {
    if (entry.kind === 'offline') {
      if (!await removeOfflineProject(entry.id)) return { ok: false, message: tUi('project.browser.removeFailed') };
      await refreshBrowserCopies();
      return { ok: true };
    }
    const state = get();
    if (state.projectLoading || pendingSaves.has(entry.id)) return { ok: false, message: tUi('project.busy') };
    if (!entry.savedAttempt) return { ok: false, message: tUi('project.browser.removeFailed') };
    const active = state.project.id === entry.id && state.saveOrigin.savedAttempt === entry.savedAttempt;
    if (state.project.id === entry.id && state.dirty && !active) return { ok: false, message: tUi('project.browser.removeFailed') };
    const loading = { id: entry.id, name: entry.name };
    if (active) {
      clearTimeout(saveTimer);
      set({ projectLoading: loading, dirty: false });
    }
    await settleProjectDraft(entry.id, entry.savedAttempt);
    const stillStored = await readProjectDraftInfo(entry.id);
    if (active && get().projectLoading === loading) {
      if (!stillStored) {
        get().replaceProject(initial);
        safeLocal(() => localStorage.removeItem(LAST_ID_KEY), undefined);
        // The built-in default now sits under the home screen, which is the first-visit state again.
        set({ atHome: true, workspaceOpened: false, saveOrigin: { baseRevision: null } });
      } else {
        set({ projectLoading: null, dirty: state.dirty });
        if (state.dirty && state.saveStatus === 'editing') scheduleSave(get);
      }
    }
    await refreshBrowserCopies();
    return stillStored ? { ok: false, message: tUi('project.browser.removeFailed') } : { ok: true };
  },

  async importProject(fileProject, options) {
    if (projectOpBusy || get().projectLoading) return { ok: false, message: tUi('project.busy') };
    projectOpBusy = true;
    const restore = 'revision' in options;
    try {
      if (restore && (await readProjectDraftInfo(fileProject.id) || (get().project.id === fileProject.id && get().dirty))) {
        return { ok: false, message: tUi('project.import.saveFirst') };
      }
      if (get().dirty) await get().save();
      if (get().dirty && get().saveStatus !== 'browser') return { ok: false, message: tUi('shell.loading.saveRequired') };

      const previous = get().project;
      let saved: Project;
      if (restore) {
        if (!get().serverOnline) return { ok: false, message: tUi('project.offlineTitle') };
        saved = await api.restoreProjectFile(fileProject, options.revision);
      } else {
        const now = new Date().toISOString();
        const copy = { ...fileProject, id: `${projectIdFor('import')}-${Date.now().toString(36)}`, name: options.name, createdAt: now, updatedAt: now };
        const published = get().serverOnline ? await api.createProjectFile(copy).catch(error => {
          if (!isConnectionError(error)) throw error;
          set({ serverOnline: false });
        }) : undefined;
        if (!published) {
          const stored = await writeProjectDraft(copy, null, { pendingCreation: true, recoveryLabel: tUi('project.recoveryCopy') });
          if (!stored) return { ok: false, message: tUi('project.import.noBrowserStorage') };
          await refreshBrowserCopies();
          if (get().project === previous) get().replaceProject(copy, { draft: stored.draft });
          get().notify(tUi('project.import.browserCopy', { name: copy.name }), 'info');
          return { ok: true, id: copy.id };
        }
        saved = published;
      }

      const opened = get().project === previous;
      if (opened) get().replaceProject(saved);
      void get().refreshProjects();
      get().notify(tUi(restore ? 'project.import.restored' : opened ? 'docs.project.loaded' : 'project.toast.copySaved', { name: saved.name }), 'ok');
      return { ok: true, id: saved.id };
    } catch (error) {
      return projectActionError(error);
    } finally {
      projectOpBusy = false;
    }
  },

  update(mutator, opts) {
    if(get().projectLoading)return false;
    if(get().previewProject){get().notify(tUi('layout.review.previewReadOnly'),'info');return false;}
    if (storeHooks.beforeEdit && !storeHooks.beforeEdit()) return false; // T8: read-only while someone else holds the edit lock
    const prev = get().project;
    const draft = structuredClone(prev);
    mutator(draft);
    draft.updatedAt = new Date().toISOString();
    const history = opts?.history ?? true;
    if (!history) derivedFrom.set(draft, prev);
    activateCatalog(draft);
    const staleHall = draft.halls.length > 0 && !draft.halls.some((hall) => hall.id === get().hallId);
    set({
      project: draft,
      ...(opts?.restoredRevision ? { saveOrigin: { ...get().saveOrigin, baseRevision: opts.restoredRevision } } : {}),
      past: history ? [...get().past.slice(-HISTORY_LIMIT + 1), prev] : get().past,
      future: history ? [] : get().future,
      dirty: true,
      saveStatus: 'editing',
      analysisPending: true,
    });
    // The active hall left the project (hall removal, version restore): switch through setHall, never by writing hallId here —
    // setHall is what retargets the thermal study and clears the selection / 2D cut of the hall that is gone.
    if (staleHall) get().setHall(draft.halls[0].id);
    scheduleSave(get);
    return true;
  },

  undo() {
    if(get().projectLoading)return;
    if (get().previewProject) { get().notify(tUi('layout.review.previewReadOnly'), 'info'); return; }
    const { past, project, future } = get();
    if (!past.length) return;
    if (storeHooks.beforeEdit && !storeHooks.beforeEdit()) return; // T8 read-only
    const prev = past[past.length - 1];
    // Undoing a hall removal puts that hall's saved result back on screen while a study may be running in another hall. The
    // thermal state holds one status, so that run ends here — with its worker (the stash kept the job id but set "done", and
    // nothing terminated the worker afterwards).
    if (get().thermal.status === 'running' && hallThermalRestore.has(prev)) get().cancelThermal();
    followSupplyAir(get(), project, prev);
    activateCatalog(prev);
    const thermal = withHallThermal(get().thermal, prev);
    const restored = hallThermalRestore.get(prev);
    set({ project: prev, past: past.slice(0, -1), future: [project, ...future], dirty: true, saveStatus: 'editing', thermal });
    // The snapshot put hall A's thermal result back and it is the result on screen now: open hall A (setHall keeps thermal state
    // that already belongs to the hall it opens, so the result survives the switch — a bare hallId write skipped that
    // bookkeeping). A result the user produced elsewhere meanwhile stays put: nothing is switched or discarded for it.
    // Without a restored result an active hall that no longer exists falls back to the first one.
    if (restored?.result && thermal.result === restored.result) {
      if (get().hallId !== restored.hallId) get().setHall(restored.hallId);
    } else if (!prev.halls.some((hall) => hall.id === get().hallId) && prev.halls[0]) {
      // the hall on screen left the project (an addition undone): back to the hall that was on screen before it was added
      const before = hallBeforeSwitch.get(prev);
      get().setHall(prev.halls.some((hall) => hall.id === before) ? before! : prev.halls[0].id);
    }
    get().runAnalysis();
    scheduleSave(get, true);
  },

  redo() {
    if(get().projectLoading)return;
    if (get().previewProject) { get().notify(tUi('layout.review.previewReadOnly'), 'info'); return; }
    const { past, project, future } = get();
    if (!future.length) return;
    if (storeHooks.beforeEdit && !storeHooks.beforeEdit()) return; // T8 read-only
    const next = future[0];
    followSupplyAir(get(), project, next);
    activateCatalog(next);
    set({ project: next, past: [...past, project], future: future.slice(1), dirty: true, saveStatus: 'editing', thermal: withHallThermal(get().thermal, next) });
    if (next.halls[0] && !next.halls.some((hall) => hall.id === get().hallId)) get().setHall(next.halls[0].id);
    get().runAnalysis();
    scheduleSave(get, true);
  },

  runAnalysis() {
    const project=get().project,revision=++analysisRevision;
    analysisWorker?.terminate();analysisWorker=null;
    if(typeof Worker!=='undefined'&&project.equipment.length>200) {
      set({analysisPending:true,analysisError:null});
      try {
        const task=new Worker(new URL('../workers/analysis.worker.ts',import.meta.url),{type:'module'});
        analysisWorker=task;
        const current=()=>revision===analysisRevision&&get().project===project;
        const fail=(msg:string)=>{if(current()){task.terminate();analysisWorker=null;set({analysisError:msg||'Analysis worker failed',analysisPending:false});}};
        task.onmessage=event=>{
          const result=event.data;
          if(!current()||result.projectId!==project.id||result.revision!==revision)return;
          task.terminate();analysisWorker=null;
          set({analysis:result.analysis??null,analysisError:result.error??null,analysisMs:result.elapsedMs??0,analysisPending:false});
        };
        task.onerror=event=>fail(event.message||'Analysis worker failed');
        task.onmessageerror=()=>fail('Analysis worker message could not be decoded');
        task.postMessage({project,library:libraryCache,revision,benchmarkBaseline:get().benchmarkBaseline});
      } catch(error) {analysisWorker?.terminate();analysisWorker=null;set({analysisError:String(error)||'Analysis worker failed',analysisPending:false});}
      return;
    }
    const t0 = performance.now();
    try {
      const analysis = analyzeProject(project, get().benchmarkBaseline);
      set({ analysis, analysisError: null, analysisMs: performance.now() - t0,analysisPending:false });
    } catch (e) {
      set({ analysis:null, analysisPending:false, analysisError: (e as Error).message, analysisMs: performance.now() - t0 });
    }
  },

  async save(mode) {
    const { project: p, saveOrigin: origin, saveStatus } = get();
    const publish = !origin.pendingCreation || mode === 'manual';
    const pending = pendingSaves.get(p.id);
    if (pending) {
      if (p !== pending.project) await stageProjectDraft(pending, undefined, true);
      await pending.task;
      const current = get();
      if (current.project.id === p.id && current.dirty && (current.project !== pending.project || (publish && !pending.publish))) {
        await current.save(mode);
      }
      return;
    }
    if (mode !== 'manual' && (!get().dirty || (!publish && saveStatus === 'browser'))) return;
    if (mode === 'manual' && !origin.pendingCreation && storeHooks.isReadOnly?.()) {
      storeHooks.beforeEdit?.();
      return;
    }
    clearTimeout(saveTimer);
    const active: PendingProjectSave = {
      project: p, publish, changed: get().dirty || saveStatus === 'browser', origin, task: Promise.resolve(), draftQueue: Promise.resolve(),
      stagedProject: saveStatus === 'browser' && origin.savedAttempt ? p : undefined,
    };
    const saveReceipt = publish ? newSaveAttempt() : undefined;
    const upload = (async () => {
      const { baseRevision, pendingCreation } = origin;
      const attempt = await stageProjectDraft(active, saveReceipt) ?? origin.savedAttempt;
      const setLocal = () => {
        const current = get();
        const hasDraft = active.stagedProject === current.project;
        if (current.saveOrigin === active.origin && (current.project === p || hasDraft)) {
          set({ dirty: true, saveStatus: hasDraft ? 'browser' : 'failed' });
        }
        return hasDraft;
      };
      if (!publish || !await reconnectServer()) { setLocal(); return; }
      try {
        // an ordinary save keeps the four-argument call; only the save that replaces the whole design says so
        const send = (project: Project, revision: string | null) => saveBefore
          ? api.saveProject(project, revision, !!pendingCreation, saveReceipt, saveBefore)
          : api.saveProject(project, revision, !!pendingCreation, saveReceipt);
        const publish = (revision: string | null) => send(p, revision).catch(error => {
          const info = apiErrorInfo(error);
          if (!pendingCreation || info.code !== 'name-taken' || !info.suggestion) throw error;
          return send({ ...p, name: info.suggestion }, revision);
        });
        const saved = await publish(baseRevision).catch(async error => {
          const info = apiErrorInfo(error);
          if ((info.status === 412 || info.status === 428) && info.revision && info.saveReceipt
            && (info.saveReceipt === saveReceipt || origin.saveReceipts?.includes(info.saveReceipt))) {
            return publish(info.revision);
          }
          if (!pendingCreation || info.code !== 'if-match-required') throw error;
          if (info.importRevision) return publish(info.importRevision);
          const published = await api.inspectProject(p.id).catch(() => undefined);
          if (published && samePublishedCopy(p, published)) return published;
          if (published) throw new Error(tUi('project.browser.publishConflict'));
          throw error;
        });
        const withSavedName = (current: Project) => current.name === p.name && saved.name !== p.name ? { ...current, name: saved.name } : current;
        const stillOpen = await queueDraftOperation(active, async () => {
          const state = get();
          const workspace = active.origin;
          const staged = state.saveOrigin === workspace && state.dirty ? state.project : active.stagedProject;
          const next = staged && staged !== p ? { project: withSavedName(staged), baseRevision: saved.updatedAt } : undefined;
          const savedAttempt = await settleProjectDraft(p.id, workspace.savedAttempt, next);
          if (get().saveOrigin === workspace) {
            const current = get().project;
            const project = withSavedName(current);
            active.origin = { baseRevision: saved.updatedAt, savedAttempt };
            active.stagedProject = savedAttempt && staged === current ? project : undefined;
            set({ saveOrigin: active.origin, project,
              ...(current === p ? { dirty: false, saveStatus: 'idle' as const, savedAt: new Date().toISOString() } : {}) });
            return true;
          }
          return false;
        });
        if (stillOpen) await writeCachedProject(saved);
        void refreshBrowserCopies();
        if (pendingCreation) {
          set(state => ({ projects: [
            { id: saved.id, name: saved.name, updatedAt: saved.updatedAt, halls: saved.halls.length },
            ...state.projects.filter(project => project.id !== saved.id),
          ] }));
          await refreshBrowserCopies();
          void get().refreshProjects();
        }
      } catch (e) {
        if (isConnectionError(e)) set({ serverOnline: false });
        const hasDraft = setLocal();
        if (storeHooks.onSaveError?.(e as Error, p, attempt, active.changed)) return; // T8: 412 revision conflict / 423 locked → conflict copy + reload
        // v2-2 project management: deleted by another client (404) · rename refused by the name rule (400 / 409)
        const info = apiErrorInfo(e);
        if (info.status === 404 && get().projectAdmin) {
          void get().handleProjectGone(p.id);
          return;
        }
        if (info.code?.startsWith('name-')) {
          const reason = tUi(info.code === 'name-taken' ? 'project.name.taken' : info.code === 'name-too-long' ? 'project.name.tooLong' : 'project.name.empty', { max: 120 });
          get().notify(tUi('project.toast.nameRejected', { name: p.name, reason }), 'error');
          return;
        }
        get().notify(tUi(hasDraft ? 'shell.toast.saveFailed' : 'shell.toast.saveFailedNoDraft', { msg: (e as Error).message }), 'error');
      }
    })();
    active.task = upload.finally(async () => {
      let queued: Promise<void>;
      do {
        queued = active.draftQueue;
        await queued;
      } while (queued !== active.draftQueue);
    });
    pendingSaves.set(p.id, active);
    try { await active.task; }
    finally { pendingSaves.delete(p.id); }
  },

  setPage(page) {
    set({ page, panelWide: page !== 'layout' });
  },
  setHall(hallId) {
    const state = get();
    const hall = state.project.halls.find((h) => h.id === hallId);
    if (!hall || hallId === state.hallId) return;
    if (state.thermal.status === 'running') state.cancelThermal();
    const view = state.view2d;
    const workspaces = { ...state.hallWorkspaces, [state.hallId]: {
      selection: [...state.selection], cameraPreset: state.cameraPreset, cameraMode: state.cameraMode,
      view: { mode: view.mode, split: view.split, activeCutId: view.activeCutId, elevation: view.elevation, depth: view.depth },
    } };
    const saved = workspaces[hallId];
    const hasReturnPlenum = (hall.ceilingPlenumHeight ?? 0) > 0;
    const selection = (saved?.selection ?? []).filter((id) => state.project.equipment.some((e) => e.id === id && e.hallId === hallId));
    const activeCutId = saved?.view.activeCutId;
    // Thermal state that already belongs to the hall being opened (undo of a hall removal restores it with the snapshot) is kept;
    // the state of another hall is reset for the new hall.
    const current = get().thermal;
    const keepsThermal = current.options.hallId === hallId && current.status !== 'running' && !!current.inputKey;
    set({
      hallId, hallWorkspaces: workspaces, selection, analysisFocus: null,
      cameraPreset: saved?.cameraPreset ?? 'iso', cameraMode: saved?.cameraMode ?? 'orbit',
      view2d: { ...view, ...(saved?.view ?? { activeCutId: null, elevation: null }),
        activeCutId: activeCutId && view.cuts.some((cut) => cut.id === activeCutId && cut.hallId === hallId) ? activeCutId : null,
        frameRequest: null },
      thermal: keepsThermal ? current : { ...current, inputKey: null, completed: null, options: { ...current.options, hallId, region: undefined, cellSize: Math.max(0.2, current.options.cellSize), includePlenum: hasReturnPlenum, coolerReturn: hasReturnPlenum ? 'plenum' : 'top' }, jobId: null, result: null, metrics: null, history: [], error: null, status: 'idle' },
    });
  },
  select(id, additive = false) {
    useRackDeviceFocus.getState().choose(get().project.id,id??'');
    if (id === null) return set({ selection: [] });
    const cur = get().selection;
    if (additive) set({ selection: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] });
    else set({ selection: [id] });
  },
  setSelection(ids) {
    useRackDeviceFocus.getState().choose(get().project.id,ids.length===1?ids[0]:'');
    set({ selection: ids });
  },
  setEditMode(editMode) {
    set({ editMode });
  },
  setOverlays(patch) {
    set({ overlays: { ...get().overlays, ...patch } });
  },
  setThermalOverlay(patch) {
    const o = get().overlays;
    set({ overlays: { ...o, thermal: { ...o.thermal, ...patch } } });
  },
  setColorMode(colorMode) {
    set({ colorMode });
  },
  setCamera(cameraPreset) {
    set({ cameraPreset, cameraNonce: get().cameraNonce + 1 });
  },
  setCameraMode(cameraMode) {
    if (get().cameraMode === cameraMode) return;
    // entering fly mode drops to eye height in the cold aisle unless the user is already there
    set(cameraMode === 'fly' && get().cameraPreset !== 'eye' && get().cameraPreset !== 'aisle' && get().cameraPreset !== 'hot-aisle'
      ? { cameraMode, cameraPreset: 'eye', cameraNonce: get().cameraNonce + 1 }
      : { cameraMode });
  },
  setPanelWide(panelWide) {
    set({ panelWide });
  },
  openAnalysis3D({ split = false, focus } = {}) {
    set((state) => ({ analysis3dOpen: true, analysisFocus: focus ?? null, view2d: { ...state.view2d, split } }));
  },
  closeAnalysis3D() {
    set((state) => ({ analysis3dOpen: false, analysisFocus: null, viewerApi: null, previewProject: null, previewAnalysis: null, view2d: { ...state.view2d, split: false } }));
  },
  setViewerApi(viewerApi) {
    set({ viewerApi });
  },

  setThermalOptions(patch) {
    const t = get().thermal;
    worker?.terminate(); worker = null;
    set({ thermal: { ...t, status: 'idle', jobId: null, inputKey: null, completed: null, result: null, metrics: null, history: [], error: null, options: { ...t.options, ...patch, overrides: { ...t.options.overrides, ...patch.overrides } } } });
  },

  startThermal() {
    const { project, thermal } = get();
    worker?.terminate(); worker = null;
    let inputs: ReturnType<typeof captureExperiment>;
    let inputKey: string;
    try {
      inputs = captureExperiment(project, thermal.options, libraryCache);
      inputKey = thermalContextKey(project, thermal.options, libraryCache);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({ thermal: { ...thermal, status: 'error', jobId: null, inputKey: null, completed: null, result: null, metrics: null, history: [], error: msg } });
      get().notify(tUi('shell.toast.thermalError', { msg }), 'error');
      return;
    }
    const jobId = `th-${randomUuid()}`;
    let nextWorker: Worker;
    try {
      nextWorker = new Worker(new URL('../workers/thermal.worker.ts', import.meta.url), { type: 'module' });
      worker = nextWorker;
      const failWorker = (msg: string) => {
        if (get().thermal.status !== 'running' || get().thermal.jobId !== jobId || get().thermal.inputKey !== inputKey) return;
        const message = msg || 'Thermal worker failed';
        set({ thermal: { ...get().thermal, status: 'error', error: message } });
        get().notify(tUi('shell.toast.thermalError', { msg: message }), 'error');
        if (worker === nextWorker) { worker.terminate(); worker = null; }
        else nextWorker.terminate();
      };
      nextWorker.onmessage = (ev: MessageEvent<ThermalWorkerResponse>) => {
        const msg = ev.data;
        const t = get().thermal;
        if (msg.jobId !== t.jobId || t.status !== 'running' || t.inputKey !== inputKey) return;
        if (msg.type === 'progress') {
          const history = [...t.history, { step: msg.metrics.step, residual: msg.metrics.residual, maxInletC: msg.metrics.maxInletC }].slice(-400);
          set({ thermal: { ...t, metrics: msg.metrics, history, result: msg.snapshot ?? t.result } });
        } else if (msg.type === 'done') {
          if (worker === nextWorker) { worker.terminate(); worker = null; }
          else nextWorker.terminate();
          if (canonicalJSON(msg.result.options) !== canonicalJSON(inputs.options)) {
            set({ thermal: { ...t, status: 'error', completed: null, result: null, metrics: null, error: 'Solver returned mismatched inputs.' } }); return;
          }
          set({ thermal: { ...t, status: 'done', metrics: msg.result.metrics, result: msg.result, completed: { inputs, result: msg.result } } });
          // D2: persist a per-hall CFD-lite snapshot (inlet bottom / middle / top) for the rack elevation documents
          try {
            const hId = t.options.hallId ?? get().hallId;
            const res = msg.result;
            if (hId && !res.options.region && !get().previewProject && !storeHooks.isReadOnly?.()) {
              get().update((d) => { d.thermalSnapshots = appendThermalSnapshot(d.thermalSnapshots, thermalSnapshotFromResult(d, hId, res, new Date().toISOString())); }, { history: false });
            }
          } catch { /* snapshot is optional */ }
          get().notify(tUi('shell.toast.thermalDone', { c: msg.result.metrics.maxInletC.toFixed(1) }), 'ok');
        } else if (msg.type === 'error') {
          if (worker === nextWorker) { worker.terminate(); worker = null; }
          else nextWorker.terminate();
          set({ thermal: { ...t, status: 'error', error: msg.message } });
          get().notify(tUi('shell.toast.thermalError', { msg: msg.message }), 'error');
        }
      };
      nextWorker.onerror = (ev) => failWorker(ev.message || 'Thermal worker failed');
      nextWorker.onmessageerror = () => failWorker('Thermal worker message could not be decoded');
      set({ thermal: { ...thermal, status: 'running', jobId, inputKey, completed: null, result: null, metrics: null, history: [], error: null } });
      const req: ThermalWorkerRequest = { type: 'run', jobId, project: inputs.project, options: inputs.options, snapshotEvery: 25, library: inputs.library };
      nextWorker.postMessage(req);
    } catch (e) {
      worker?.terminate(); worker = null;
      const msg = e instanceof Error ? e.message : String(e);
      set({ thermal: { ...thermal, status: 'error', jobId: null, inputKey: null, completed: null, result: null, metrics: null, history: [], error: msg } });
      get().notify(tUi('shell.toast.thermalError', { msg }), 'error');
      return;
    }
    if (get().overlays.thermal.mode === 'off') get().setThermalOverlay({ mode: 'slice' });
  },

  cancelThermal() {
    const t = get().thermal;
    worker?.terminate(); worker = null;
    set({ thermal: { ...t, status: 'cancelled', jobId: null, inputKey: null, completed: null, result: null, metrics: null, history: [] } });
  },

  saveThermalScenario(name) {
    const t = get().thermal;
    if (t.status !== 'done' || !t.result) return;
    const s: ThermalScenario = { id: `sc-${randomUuid()}`, name, options: structuredClone(t.result.options), metrics: structuredClone(t.result.metrics), at: new Date().toISOString() };
    set({ thermal: { ...t, scenarios: [...t.scenarios, s] } });
  },
  removeThermalScenario(id) {
    const t = get().thermal;
    set({ thermal: { ...t, scenarios: t.scenarios.filter((s) => s.id !== id) } });
  },

  setLocale(locale) {
    if (projectLocale(get().project) === locale) return;
    get().update((d) => { d.locale = locale; }, { history: false });
  },
  setGrowth(growth) {
    if (projectGrowth(get().project) === growth) return;
    // DECISIONS-v2 #1: the growth scenario sets the default spine placement (phased → central-end, single-build →
    // central-center); the Network panel can still override it, and the comparator always evaluates every candidate.
    get().update((d) => {
      d.growth = growth;
      d.network.scaleOut.spinePlacement = defaultSpinePlacement(growth);
      d.network.scaleOut.separateRoom = false;
    });
  },

  // S2: workload-first sizing suggestion (store-level, survives page switches; the Layout panel may consume and clear it)
  sizingSuggestion: null,
  setSizingSuggestion(s) {
    set({ sizingSuggestion: s });
  },

  // v2 2차 contract placeholders (T5 panel collapse · T8 UI locale / assistant / lock / versions)
  panelCollapsed: safeLocal(() => localStorage.getItem(PANEL_COLLAPSED_KEY) === '1', false),
  setPanelCollapsed(v) {
    safeLocal(() => localStorage.setItem(PANEL_COLLAPSED_KEY, v ? '1' : '0'), undefined);
    set({ panelCollapsed: v });
  },
  togglePanelCollapsed() {
    get().setPanelCollapsed(!get().panelCollapsed);
  },
  theme: safeLocal(() => localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark', 'dark' as AppTheme),
  setTheme(theme) {
    safeLocal(() => localStorage.setItem(THEME_KEY, theme), undefined);
    set({ theme });
    get().view2d.set({theme:theme==='dark'?'dark':'paper'});
  },
  navigationMode: safeLocal(() => localStorage.getItem(NAVIGATION_MODE_KEY) === 'compact' ? 'compact' : 'detailed', 'detailed' as NavigationMode),
  setNavigationMode(navigationMode) {
    safeLocal(() => localStorage.setItem(NAVIGATION_MODE_KEY, navigationMode), undefined);
    set({ navigationMode });
  },
  pendingArchitectureRackId: null,
  setPendingArchitectureRackId(id) {
    set({ pendingArchitectureRackId: id });
  },
  pendingGeneratorSetup: null,
  setPendingGeneratorSetup(pendingGeneratorSetup) {
    set({ pendingGeneratorSetup });
  },
  pendingAddCatalogId: null,
  setPendingAddCatalogId(id) {
    set({ pendingAddCatalogId: id });
  },
  uiLocale: safeLocal(() => {
    const saved = localStorage.getItem(UI_LOCALE_KEY);
    return saved === 'en' || saved === 'ko' ? saved : detectUiLocale(typeof navigator !== 'undefined' ? navigator.language : undefined);
  }, 'en' as UiLocale),
  setUiLocale(l) {
    safeLocal(() => localStorage.setItem(UI_LOCALE_KEY, l), undefined);
    set({ uiLocale: l });
  },
  assistantOpen: false,
  setAssistantOpen(v) {
    set({ assistantOpen: v });
  },
  projectLock: null,
  setProjectLock(l) {
    set({ projectLock: l });
  },
  versions: [],
  setVersions(v) {
    set({ versions: v });
  },
  // T3 power plane
  powerScenario: null,
  setPowerScenario(s) {
    set({ powerScenario: s });
  },
  powerHighlight: [],
  setPowerHighlight(ids) {
    set({ powerHighlight: ids });
  },

  libraryVersion: 0,
  libraryDirty: safeLocal(() => localStorage.getItem(LIBRARY_DIRTY_KEY) === '1', false),
  async loadLibrary() {
    // offline cache first so the catalog page works without the server
    const cached = safeLocal(() => localStorage.getItem(LIBRARY_KEY), null);
    let cachedLib: CachedLibrary | null = null;
    if (cached) {
      cachedLib = safeLocal(() => JSON.parse(cached) as CachedLibrary, null);
      if (cachedLib) {
        // the revision of the server's library these came from — what an offline edit was made on
        libraryRevision = typeof cachedLib.revision === 'string' ? cachedLib.revision : undefined;
        setLibraryCache(cachedLib);
        activateCatalog(get().project);
        set({ libraryVersion: get().libraryVersion + 1 });
        get().runAnalysis();
      }
    }
    if (!get().serverOnline) return;
    // edits saved while offline win over the server copy: push them first, then adopt what the server returns
    if (get().libraryDirty && cachedLib) {
      const seq = ++librarySeq;
      try {
        // what this browser had before the offline edits (kept by saveLibrary): with it, an entry deleted here is told from one never had
        const base = safeLocal(() => JSON.parse(localStorage.getItem(LIBRARY_BASE_KEY) ?? 'null') as CatalogLibrary | null, null);
        // made on the revision the edits came from; the server's library changed since — merged with it, and nothing of either is lost
        const { saved, outcome } = await putLibraryMerged({ items: cachedLib.items ?? [], cables: cachedLib.cables ?? [] }, base, libraryRevision, get().project.id);
        // A library saved while this push was in flight is the newer one: this answer is not adopted over it.
        if (seq !== librarySeq) return;
        setLibraryCache(saved);
        libraryRevision = saved.revision;
        safeLocal(() => localStorage.setItem(LIBRARY_KEY, cacheText()), undefined);
        safeLocal(() => localStorage.removeItem(LIBRARY_DIRTY_KEY), undefined);
        safeLocal(() => localStorage.removeItem(LIBRARY_BASE_KEY), undefined);
        activateCatalog(get().project);
        set({ libraryDirty: false, libraryVersion: get().libraryVersion + 1 });
        get().runAnalysis();
        get().notify(tUi('shell.toast.librarySynced', { n: (saved.items ?? []).length }), 'ok');
        if (outcome.kept || outcome.conflicts.length) sayMerged(get().notify, outcome);
        return;
      } catch (e) {
        // changed on the server while the merged push was in flight: nothing is on the server; the edits stay here, to be pushed again
        if (libraryChanged(e)) get().notify(tUi('shell.toast.libraryChanged', { msg: (e as Error).message }), 'error');
        // a rejected PUT (423 locked / 400 invalid) is not an offline state: stop here and keep the local edits for a retry
        else if (isConnectionError(e)) get().notify(tUi('shell.toast.librarySyncFailed', { msg: (e as Error).message }), 'error');
        else get().notify(tUi('shell.toast.librarySaveFailed', { msg: (e as Error).message }), 'error');
        return; // keep the dirty cache; never let the server copy overwrite it
      }
    }
    try {
      const seq = ++librarySeq;
      const prevSerialized = JSON.stringify({ items: libraryCache.items, cables: libraryCache.cables });
      const lib = await api.getCatalogLibrary();
      if (seq !== librarySeq) return; // a newer load/save superseded this response
      // the server's file is not a library: what came back is empty, and the user is told why.
      if (lib.loadError?.length) get().notify(tUi('shell.toast.libraryLoadFailed', { msg: lib.loadError.slice(0, 3).join('; ') }), 'error');
      setLibraryCache(lib);
      libraryRevision = lib.revision;
      const nextSerialized = JSON.stringify({ items: libraryCache.items, cables: libraryCache.cables });
      safeLocal(() => localStorage.setItem(LIBRARY_KEY, cacheText()), undefined);
      if (nextSerialized !== prevSerialized) {
        activateCatalog(get().project);
        set({ libraryVersion: get().libraryVersion + 1 });
        get().runAnalysis();
      }
    } catch (e) {
      // a 404 means the server predates the S3 route (no library) — not an error worth a toast
      if (!/^404/.test((e as Error).message)) get().notify(tUi('shell.toast.libraryLoadFailed', { msg: (e as Error).message }), 'error');
    }
  },
  async saveLibrary(lib) {
    // polish v2 2차 (QA collab #7): the library is server-global — blocked while another holder has the current project's lock
    if (storeHooks.beforeEdit && !storeHooks.beforeEdit()) return false;
    const seq = ++librarySeq;
    // what this browser had before this save: should the server refuse it — the library changed there —, it tells an entry deleted
    // here from one never had
    const base: CatalogLibrary = { items: (libraryCache.items ?? []).slice(), cables: (libraryCache.cables ?? []).slice() };
    let saved: CatalogLibrary & { revision?: string } = lib;
    let outcome: MergeOutcome = { kept: 0, conflicts: [] };
    let dirty = false;
    if (get().serverOnline) {
      try {
        // made on the revision of the library this one was edited from
        ({ saved, outcome } = await putLibraryMerged({ items: lib.items ?? [], cables: lib.cables ?? [] }, base, libraryRevision, get().project.id));
      } catch (e) {
        const msg = (e as Error).message;
        // changed on the server while the merged save was in flight: nothing is saved — here or there — and the change is still where it was made
        if (libraryChanged(e) && get().serverOnline) {
          get().notify(tUi('shell.toast.libraryChanged', { msg }), 'error');
          return false;
        }
        // only a lost connection keeps the edit as an offline-dirty cache that syncs later; a server rejection (423 / 400 / 413)
        // saves nothing — neither on the server nor in the browser — and says so
        if (!isConnectionError(e) && get().serverOnline) {
          get().notify(tUi('shell.toast.librarySaveRejected', { msg }), 'error');
          return false;
        }
        dirty = true;
        get().notify(tUi('shell.toast.librarySaveFailed', { msg }), 'error');
      }
    } else {
      dirty = true;
    }
    if (seq !== librarySeq) return !dirty;
    setLibraryCache(saved);
    // on the server: what it says its revision is. Kept offline: the one the edits were made on, to push them on.
    if (!dirty) libraryRevision = saved.revision;
    safeLocal(() => localStorage.setItem(LIBRARY_KEY, cacheText()), undefined);
    if (dirty) {
      safeLocal(() => localStorage.setItem(LIBRARY_DIRTY_KEY, '1'), undefined);
      // what the edits were made on, kept the first time; it goes when they are on the server
      if (!safeLocal(() => localStorage.getItem(LIBRARY_BASE_KEY), null)) safeLocal(() => localStorage.setItem(LIBRARY_BASE_KEY, JSON.stringify(base)), undefined);
    } else safeLocal(() => { localStorage.removeItem(LIBRARY_DIRTY_KEY); localStorage.removeItem(LIBRARY_BASE_KEY); }, undefined);
    set({ libraryDirty: dirty });
    if (!dirty && (outcome.kept || outcome.conflicts.length)) sayMerged(get().notify, outcome);
    activateCatalog(get().project);
    set({ libraryVersion: get().libraryVersion + 1 });
    get().runAnalysis();
    return true;
  },
  async resetProjectToTemplate(template) {
    // integration v2 2차: a template reset replaces and re-saves the project → blocked while someone else holds the edit lock (T8)
    if (projectOpBusy || get().projectLoading) return;
    if (storeHooks.beforeEdit && !storeHooks.beforeEdit()) return;
    const current = get().project;
    projectOpBusy = true;
    try {
      let fresh: Project;
      if (get().serverOnline && get().projectAdmin) {
        // v2-2: a template preview (dryRun) — nothing is stored, so no throwaway project lands in Recently deleted
        fresh = await api.createProject({ template: 'reference', dryRun: true });
      } else if (get().serverOnline) {
        fresh = await api.createProject({ template: 'reference' });
        // the server assigned a new id: drop it again so the reset stays in place
        await api.deleteProject(fresh.id).catch(() => undefined);
      } else {
        fresh = createReferenceProject().project;
      }
      // the project changed while the template was being prepared (an edit, another project opened): the reset must not
      // replace that — and it must not pass silently either
      if (get().project !== current) {
        get().notify(tUi('shell.toast.templateResetCancelled'), 'info');
        return;
      }
      fresh = { ...fresh, id: current.id, name: current.name, createdAt: current.createdAt };
      get().replaceProject(fresh, { saveOrigin: get().saveOrigin });
      // The design that was replaced stays one Undo step away — the confirmation says so — and this save tells the server to keep
      // it as a 'pre-reset' version: as a plain autosave it would coalesce away the snapshot of the last minutes of work on it.
      set({ past: [current], future: [] });
      saveBefore = 'template-reset';
      try { await get().save(); } finally { saveBefore = undefined; }
      void get().refreshProjects();
      if (get().saveStatus === 'failed') {
        get().notify(tUi('shell.toast.templateResetFailed', { msg: tUi('shell.topbar.saveFailed') }), 'error');
      } else {
        get().notify(tUi('shell.toast.templateReset', { name: current.name, template: tUi(template === 'reference' ? 'shell.toast.tplHall' : 'shell.toast.tplHall') }), 'ok');
      }
    } catch (e) {
      get().notify(tUi('shell.toast.templateResetFailed', { msg: (e as Error).message }), 'error');
    } finally {
      projectOpBusy = false;
    }
  },

  // ── halls lifecycle ──
  addHall(opts) {
    let id: string | null = null;
    const from = get().hallId;
    const ok = get().update((d) => {
      const r = addHallToProject(d, { locale: currentUiLocale(), ...opts });
      id = r.hallId;
      Object.assign(d, r.project);
    });
    if (!ok || !id) return null;
    const snapshot = get().past.at(-1);
    if (snapshot) hallBeforeSwitch.set(snapshot, from);
    get().setHall(id);
    return id;
  },
  renameHall(id, name) {
    const hall = get().project.halls.find((h) => h.id === id);
    if (!hall || !name.trim() || hall.name === name.trim() || get().project.halls.some(h => h.id !== id && h.name.trim().toLowerCase() === name.trim().toLowerCase())) return false;
    return get().update((d) => { Object.assign(d, renameHallInProject(d, id, name)); });
  },
  duplicateHall(id, withLayout) {
    if (!get().project.halls.some((h) => h.id === id)) return null;
    let nid: string | null = null;
    const from = get().hallId;
    const ok = get().update((d) => {
      const r = duplicateHallInProject(d, id, { withLayout, locale: currentUiLocale() });
      nid = r.hallId;
      Object.assign(d, r.project);
    });
    if (!ok || !nid) return null;
    const snapshot = get().past.at(-1);
    if (snapshot) hallBeforeSwitch.set(snapshot, from);
    get().setHall(nid);
    return nid;
  },
  removeHall(id) {
    const p = get().project;
    if (p.halls.length <= 1 || !p.halls.some((h) => h.id === id)) return false;
    const th0 = get().thermal;
    const ok = get().update((d) => { Object.assign(d, removeHallFromProject(d, id)); });
    if (!ok) return false;
    const th = get().thermal;
    const resultGone = th0.result?.options.hallId === id;
    const completedResult = resultGone && th0.status === 'done';
    // backlog T3 (7): the removed hall's thermal result / scenarios travel with the undo snapshot instead of being lost
    const before = get().past[get().past.length - 1];
    if (before) {
      hallThermalRestore.set(before, {
        hallId: id,
        scenarios: th0.scenarios.filter((sc) => sc.options.hallId === id),
        result: completedResult ? th0.result : null,
        metrics: completedResult ? th0.metrics : null,
        history: completedResult ? th0.history : [],
        status: completedResult ? th0.status : 'idle',
        inputKey: completedResult ? th0.inputKey : null,
        completed: completedResult ? th0.completed : null,
        options: completedResult ? th0.options : undefined,
      });
    }
    hallThermalDrop.set(get().project, id);
    set({
      thermal: {
        ...th,
        scenarios: th.scenarios.filter((sc) => sc.options.hallId !== id),
        ...(resultGone ? { result: null, metrics: null, history: [], status: 'idle' as const, inputKey: null, completed: null } : {}),
      },
    });
    const halls = get().project.halls;
    if (get().hallId === id || !halls.some((h) => h.id === get().hallId)) get().setHall(halls[0].id);
    return true;
  },

  // ── v2-2 project management ──
  async purgeTrash(olderThanDays) {
    try {
      const r = await api.purgeTrash(olderThanDays);
      await get().refreshTrash();
      return { ok: true as const, removed: r.removed };
    } catch (e) {
      return { ok: false as const, message: (e as Error).message };
    }
  },
  async refreshTrash() {
    if (!get().serverOnline || !get().projectAdmin) return;
    try {
      set({ trash: await api.listTrash() });
    } catch {
      /* keep the previous list */
    }
  },
  async newProject({ name, template, gpuExampleId, gpuCount, preset, hallName }) {
    const blocked = projectAdminBlocked(get);
    if (blocked) return blocked;
    if (projectOpBusy || get().projectLoading) return { ok: false, message: tUi('project.busy') };
    projectOpBusy = true;
    try {
      const created = await api.createProject({
        template, name,
        ...(template === 'gpu-example' ? { gpuExampleId, gpuCount } : {}),
        ...(hallName !== undefined ? { hallName } : {}),
        ...(template === 'empty' && preset ? { preset } : {}),
      });
      await get().openProject(created.id,{name:created.name});
      if (get().project.id === created.id) {
        set({page:'layout',panelWide:true,selection:[],previewProject:null,previewAnalysis:null});
      }
      await get().refreshProjects();
      get().notify(tUi('project.toast.created', { name: created.name }), 'ok');
      return { ok: true, id: created.id };
    } catch (e) {
      return projectActionError(e);
    } finally {
      projectOpBusy = false;
    }
  },
  async saveAsNewProject(o) {
    const blocked = projectAdminBlocked(get);
    if (blocked) return blocked;
    if (projectOpBusy || get().projectLoading) return { ok: false, message: tUi('project.busy') };
    projectOpBusy = true;
    try {
      // overrides go into a clone only: the open project (and its server file) keep their values
      const body: Project = structuredClone(get().project);
      body.name = o.name;
      if (o.client !== undefined) body.client = o.client;
      if (o.description !== undefined) body.description = o.description;
      if (o.siteName !== undefined) body.site.name = o.siteName;
      if (o.siteLocation !== undefined) body.site.location = o.siteLocation;
      const created = await api.createProject(body);
      await get().openProject(created.id,{name:created.name});
      const opened=get().project.id===created.id;
      if (opened) {
        set({page:'layout',panelWide:true,selection:[],previewProject:null,previewAnalysis:null});
      }
      await get().refreshProjects();
      get().notify(tUi(opened?'project.toast.copyOpened':'project.toast.copySaved',{name:created.name}),opened?'ok':'info');
      return { ok: true, id: created.id };
    } catch (e) {
      return projectActionError(e);
    } finally {
      projectOpBusy = false;
    }
  },
  async deleteProject(id) {
    const blocked = projectAdminBlocked(get);
    if (blocked) return blocked;
    if (projectOpBusy || get().projectLoading) return { ok: false, message: tUi('project.busy') };
    projectOpBusy = true;
    try {
      const isCurrent = id === get().project.id;
      const name = isCurrent ? get().project.name : (get().projects.find((p) => p.id === id)?.name ?? id);
      if (isCurrent) {
        clearTimeout(saveTimer);
        if (get().dirty) await get().save();
        if (get().project.id === id && get().dirty) return { ok: false, message: tUi('shell.loading.saveRequired') };
      }
      await api.deleteProject(id);
      // Its copy in this browser goes with it: cached for a start without the server, it
      // would reopen a project that is no more.
      await removeOfflineProject(id);
      let list: ProjectListItem[];
      try {
        list = await api.listProjects();
      } catch {
        list = get().projects.filter((p) => p.id !== id);
      }
      set({ projects: list });
      // re-check after the awaits: the user may have switched to another project while the deletion was in flight
      let nextName: string | undefined;
      if (get().project.id === id) {
        clearTimeout(saveTimer);
        set({ dirty: false });
        const next = pickFallbackProject(list, id);
        if (next) await get().openProject(next, { skipSave: true });
        // still on the deleted project: there was no other one, or the next one could not be opened (openProject has said why).
        // Leave it for Home — staying in it, the next edit brought a deleted project back as a browser copy — and leave it
        // altogether: as the current one it was still "the work to go back to", and as the one last opened it was reopened.
        if (get().project.id === id) {
          get().replaceProject(initial);
          safeLocal(() => localStorage.removeItem(LAST_ID_KEY), undefined);
          set({ atHome: true, workspaceOpened: false, saveOrigin: { baseRevision: null } });
          nextName = next ? list.find((p) => p.id === next)?.name ?? next : undefined;
        }
      }
      await get().refreshTrash();
      get().notify(nextName ? tUi('project.toast.deletedNextFailed', { name, next: nextName }) : tUi('project.toast.deleted', { name }), nextName ? 'info' : 'ok');
      return { ok: true };
    } catch (e) {
      return projectActionError(e);
    } finally {
      projectOpBusy = false;
    }
  },
  async restoreProject(entry) {
    const blocked = projectAdminBlocked(get);
    if (blocked) return blocked;
    if (projectOpBusy || get().projectLoading) return { ok: false, message: tUi('project.busy') };
    projectOpBusy = true;
    try {
      const r = await api.restoreTrash(entry);
      await get().refreshProjects();
      await get().openProject(r.project.id, { loaded: r.project });
      await get().refreshTrash();
      get().notify(tUi(r.renamedId || r.renamedName ? 'project.toast.restoredRenamed' : 'project.toast.restored', { name: r.project.name }), 'ok');
      return { ok: true, id: r.project.id };
    } catch (e) {
      return projectActionError(e);
    } finally {
      projectOpBusy = false;
    }
  },
  async handleProjectGone(id) {
    if (projectOpBusy || goneHandling || get().project.id !== id || !get().serverOnline) return;
    goneHandling = true;
    let recovering: AppState['projectLoading'] = null;
    try {
      try {
        await api.getProject(id);
        return; // still there (a transient list glitch)
      } catch (e) {
        if (apiErrorInfo(e).status !== 404) return;
      }
      const state = get();
      if (state.project.id !== id || state.projectLoading) return;
      clearTimeout(saveTimer);
      const name = state.project.name;
      if (state.dirty) {
        recovering = { id, name };
        set({ projectLoading: recovering });
        const draft = await recoverBrowserProject(state.project, state.saveOrigin.savedAttempt);
        if (get().projectLoading !== recovering) return;
        if (!draft) {
          get().notify(tUi('project.browser.recoveryFailed'), 'error');
          return;
        }
        get().replaceProject(draft.project, { draft });
        set({ projects: get().projects.filter(project => project.id !== id) });
        get().notify(tUi('project.browser.recovered', { name: draft.project.name }), 'info');
        void get().refreshTrash();
        return;
      }
      const list = await api.listProjects().catch(() => get().projects.filter((p) => p.id !== id));
      if (get().project !== state.project || get().projectLoading) return;
      set({ projects: list, dirty: false });
      const nextId = pickFallbackProject(list, id);
      if (nextId) await get().openProject(nextId, { skipSave: true });
      else get().replaceProject(await api.createProject({ template: 'reference' }));
      get().notify(tUi('project.toast.goneRemote', { name, next: get().project.name }), 'error');
      void get().refreshTrash();
    } catch {
      /* stay on the local copy; the next save / poll retries */
    } finally {
      if (recovering && get().projectLoading === recovering) set({ projectLoading: null });
      goneHandling = false;
    }
  },

  notify(text, kind = 'info') {
    const id = Date.now();
    set({ toast: { id, kind, text } });
    setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, 4500);
  },
  setPreviewProject(p,analysis=null) {
    set({ previewProject: p, previewAnalysis: p?analysis:null,...(p?{editMode:false,selection:[]}:{} ) });
  },
}));

// Derived thermal fields are only current for the exact design/options/catalog that produced them.
// A completed run's timestamp/saved snapshot updates are deliberately excluded by thermalContextKey.
const thermalKeyCache = new WeakMap<Project, Map<ThermalOptions, { lib: number; key: string }>>();

export function cachedThermalContextKey(project: Project, options: ThermalOptions, libraryVersion: number): string {
  let byOpt = thermalKeyCache.get(project);
  const hit = byOpt?.get(options);
  if (hit && hit.lib === libraryVersion) return hit.key;
  const key = thermalContextKey(project, options, libraryCache);
  if (!byOpt) {
    byOpt = new Map();
    thermalKeyCache.set(project, byOpt);
  }
  byOpt.set(options, { lib: libraryVersion, key });
  return key;
}

function sameThermalInputs(a: Project, b: Project): boolean {
  return a.halls === b.halls
    && a.equipment === b.equipment
    && a.containments === b.containments
    && a.reservations === b.reservations
    && a.cooling === b.cooling
    && a.catalogExtensions === b.catalogExtensions
    && a.cableExtensions === b.cableExtensions;
}

useApp.subscribe((state, previous) => {
  const thermal = state.thermal;
  if (!thermal.inputKey) return;
  if (
    thermal.options === previous.thermal.options
    && state.libraryVersion === previous.libraryVersion
    && (state.project === previous.project || sameThermalInputs(state.project, previous.project))
  ) return;
  let same = false;
  try {
    same = cachedThermalContextKey(state.project, thermal.options, state.libraryVersion) === thermal.inputKey;
  } catch {
    same = false;
  }
  if (same) return;
  worker?.terminate(); worker = null;
  useApp.setState({ thermal: { ...thermal, status: 'idle', jobId: null, inputKey: null, completed: null, result: null, metrics: null, history: [], error: null } });
});

// S4: dev/QA hook — lets headless screenshot scripts drive the store (fly mode, pages, viewerApi.flyTo) without UI clicks.
declare global {
  interface Window { __aidcApp?: typeof useApp }
}
if (typeof window !== 'undefined') {
  window.__aidcApp = useApp;
  window.addEventListener('focus', refreshBenchmarkBaseline);
  window.addEventListener('focus', () => void refreshBrowserCopies());
  window.addEventListener('storage', event => {
    if (event.key === null || event.key === PROJECT_DRAFT_CHANGE || event.key.startsWith(PROJECT_DRAFT_PREFIX)) void refreshBrowserCopies();
  });
  window.addEventListener('offline', () => useApp.setState({ serverOnline: false }));
  window.addEventListener('online', () => {
    void reconnectServer().then(connected => {
      const state = useApp.getState();
      if (connected && state.dirty && state.saveStatus === 'browser' && !state.saveOrigin.pendingCreation) void state.save();
    });
  });
}
// fix v2 2차 (QA): an edit from the last 1.5 s before the tab is hidden / closed is flushed instead of waiting for the timer
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshBenchmarkBaseline();
    if (document.visibilityState === 'hidden' && useApp.getState().dirty) {
      clearTimeout(saveTimer);
      void useApp.getState().save();
    }
  });
}
