import type { CableType, CatalogItem, CatalogLibrary, GpuExampleId, InferenceXBaseline, InferenceXPublicRow, LatestRelease, OperationsRun, OperationsRunSummary, OperationsScenario, InfrastructureObservation, Project, ProjectAnalysis, ProjectTemplateId, ReleaseRuntime } from '@aidc/core';
import { NATIVE_SCENE_MAX_BYTES } from '@aidc/core';
import { commonHeaders, saveHeaders, session, setSharedSecret } from './session.ts';

export interface ProjectListItem {
  id: string;
  name: string;
  updatedAt: string;
  gpus?: number;
  // v2-2 project management (GET /api/projects): summary + history of each project
  halls?: number;
  racks?: number;
  versions?: number;
  savedBy?: string;
  savedAt?: string;
  // what a start-screen row shows next to the counts
  client?: string;
  site?: string;
  itBudgetKW?: number;
}

/** v2-2: a recoverable delete (GET /api/projects/trash) */
export interface TrashEntry {
  entry: string;
  id: string;
  name: string;
  deletedAt: string;
  deletedBy: string | null;
  updatedAt: string;
  halls: number;
  racks: number;
  gpus: number;
  versions: number;
  savedBy?: string;
}

export type ExportFormat = 'usd' | 'godot' | 'unreal' | 'json' | 'docs' | 'drawings' | 'deploy' | 'all';

export function isConnectionError(error: unknown): boolean {
  return error instanceof Error && ['TypeError', 'AbortError', 'NetworkError', 'TimeoutError'].includes(error.name);
}

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = 15000, retried = false): Promise<T> {
  const ctrl = new AbortController();
  const abort=()=>ctrl.abort();
  init.signal?.addEventListener('abort',abort,{once:true});
  if(init.signal?.aborted)ctrl.abort();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const sentSecret = session.secret;
    const res = await fetch(path, {
      ...init,
      signal: ctrl.signal,
      // T8: shared secret + display name on every call (session.ts)
      headers: { ...commonHeaders(), ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
    });
    // v2-2 QA: parallel start-up requests all get 401 — once one of them has obtained the secret, the others retry without asking again
    if (res.status === 401 && !retried && session.secret && session.secret !== sentSecret) {
      clearTimeout(timer);
      return request<T>(path, init, timeoutMs, true);
    }
    // T8: AIDC_SHARED_SECRET — ask once, then retry
    if (res.status === 401 && !retried && session.requestSecret) {
      const secret = session.requestSecret();
      if (secret) {
        setSharedSecret(secret);
        clearTimeout(timer);
        return request<T>(path, init, timeoutMs, true);
      }
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      let body: unknown;
      try {
        body = text ? JSON.parse(text) : undefined;
      } catch {
        body = undefined;
      }
      // v2-2: status + parsed body ride along (project management reads `code` / `suggestion` / `lock`)
      throw Object.assign(new Error(`${res.status} ${res.statusText}${text ? ` — ${text.slice(0, 200)}` : ''}`), { status: res.status, body });
    }
    const ct = res.headers.get('content-type') ?? '';
    return (ct.includes('application/json') ? await res.json() : await res.blob()) as T;
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort',abort);
  }
}

export interface DataDirSettings {
  dataDir: string;
  source: 'option' | 'env' | 'file' | 'default';
  defaultDir: string;
  override: string | null;
  overrideFile: string;
  envSet: boolean;
  autoRestart: boolean;
}

const readProject = (id: string, signal?: AbortSignal) => request<Project>(`/api/projects/${encodeURIComponent(id)}`, { signal, cache: 'no-store' });

export const api = {
  nativeViewInfo(): Promise<{ available: boolean; reason: string | null; active: import('@aidc/core').NativeViewSession[] }> { return request('/api/native-view'); },
  async nativeViewOpen(scene: ArrayBuffer, quality: 'normal' | 'high', scale: number, backend: 'forward_plus' | 'gl_compatibility', cancelled: () => boolean = () => false, fieldPacket?: (sceneSha256: string) => ArrayBuffer): Promise<import('@aidc/core').NativeViewSession> {
    const check = () => { if (cancelled()) throw new Error('Scene transfer cancelled.'); };
    check();
    if (scene.byteLength > NATIVE_SCENE_MAX_BYTES) throw new Error(`Native scene is ${(scene.byteLength/1048576).toFixed(1)} MiB; the transfer limit is ${NATIVE_SCENE_MAX_BYTES/1048576} MiB.`);
    if (!globalThis.crypto?.subtle) throw new Error('Native view export requires HTTPS or localhost.');
    const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', scene)), n => n.toString(16).padStart(2, '0')).join('');
    check();
    const field = fieldPacket?.(sha256);
    check();
    const fieldSha = field ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', field)), n => n.toString(16).padStart(2, '0')).join('') : undefined;
    check();
    const upload = await request<{ id: string; chunkBytes: number }>('/api/native-view/uploads', { method: 'POST', body: JSON.stringify({ byteLength: scene.byteLength, sha256, quality, scale, backend, ...(field ? { field: { byteLength: field.byteLength, sha256: fieldSha } } : {}) }) });
    const path = `/api/native-view/uploads/${encodeURIComponent(upload.id)}`;
    let opened = false;
    try {
      for (let offset = 0; offset < scene.byteLength; offset += upload.chunkBytes) {
        check();
        // Blob chunks keep binary uploads out of the DevTools request-body
        // event stream; inspecting large ArrayBuffer uploads duplicates the GLB.
        await request(`${path}?offset=${offset}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: new Blob([scene.slice(offset, offset + upload.chunkBytes)],{type:'application/octet-stream'}) }, 30000);
      }
      if (field) for (let offset = 0; offset < field.byteLength; offset += upload.chunkBytes) {
        check();
        await request(`${path}/field?offset=${offset}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: new Blob([field.slice(offset, offset + upload.chunkBytes)],{type:'application/octet-stream'}) }, 30000);
      }
      check();
      const session = await request<import('@aidc/core').NativeViewSession>(`${path}/open`, { method: 'POST' }, 120000);
      opened = true; return session;
    } finally { if (!opened) await request(path, { method: 'DELETE' }).catch(() => {}); }
  },
  nativeViewStatus(id: string): Promise<import('@aidc/core').NativeViewSession> { return request(`/api/native-view/sessions/${encodeURIComponent(id)}`); },
  nativeViewControl(id: string, kind: 'stale' | 'close'): Promise<import('@aidc/core').NativeViewSession> { return request(`/api/native-view/sessions/${encodeURIComponent(id)}/control`, { method: 'POST', body: JSON.stringify({ kind }) }); },
  operationsRun(project:Project,scenario:OperationsScenario):Promise<OperationsRun> { return request(`/api/operations/${encodeURIComponent(project.id)}/runs`,{method:'POST',body:JSON.stringify({project,scenario})},60000); },
  operationsRuns(projectId:string):Promise<{runs:OperationsRunSummary[]}> { return request(`/api/operations/${encodeURIComponent(projectId)}/runs`); },
  operationsLoad(projectId:string,id:string):Promise<OperationsRun> { return request(`/api/operations/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(id)}`); },
  operationsObserve(project:Project,observations:unknown):Promise<{inserted:number;duplicates:number}> { return request(`/api/operations/${encodeURIComponent(project.id)}/observations`,{method:'POST',body:JSON.stringify({project,observations})}); },
  operationsObservations(projectId:string):Promise<{observations:(InfrastructureObservation & {provenance:'imported';receivedAt:string})[];truncated?:boolean}> { return request(`/api/operations/${encodeURIComponent(projectId)}/observations`); },
  operationsHistory(projectId:string,query:import('@aidc/core').ObservationHistoryQuery):Promise<import('@aidc/core').ObservationHistory> { const params=new URLSearchParams(Object.entries(query).filter(([,v])=>v!==undefined).map(([k,v])=>[k,String(v)]));return request(`/api/operations/${encodeURIComponent(projectId)}/observations/history?${params}`); },
  async health(): Promise<boolean> {
    try {
      await request('/api/health', {}, 2500);
      return true;
    } catch {
      return false;
    }
  },
  releaseRuntime: (signal: AbortSignal) => request<{ version: string; releaseRuntime?: ReleaseRuntime }>('/api/health', { signal }, 2500),
  latestRelease: (signal: AbortSignal) => request<{ release: LatestRelease | null }>('/api/release/latest', { signal }, 6500),
  /** v2-2: server capabilities (GET /api/health `features`; 'project-trash' = recoverable deletes + name rules) */
  async features(): Promise<string[]> {
    try {
      const h = await request<{ features?: unknown }>('/api/health', {}, 2500);
      return Array.isArray(h.features) ? h.features.filter((f): f is string => typeof f === 'string') : [];
    } catch {
      return [];
    }
  },
  listProjects: () => request<ProjectListItem[]>('/api/projects'),
  getProject: readProject,
  inspectProject: readProject,
  inspectComparisonSource: (id: string, revision?: string, signal?: AbortSignal) =>
    request<{ revision: string; project?: Project }>(`/api/projects/${encodeURIComponent(id)}/comparison-source${revision ? `?revision=${encodeURIComponent(revision)}` : ''}`, { signal, cache: 'no-store' }),
  inspectProjectVersion: (id: string, version: string, signal?: AbortSignal) =>
    request<Project>(`/api/projects/${encodeURIComponent(id)}/versions/${encodeURIComponent(version)}`, { signal }),
  createProject: (body: { template: ProjectTemplateId; gpuExampleId?: GpuExampleId; gpuCount?: number; preset?: string; pods?: number; name?: string; hallName?: string; dryRun?: boolean } | Project) =>
    request<Project>('/api/projects', { method: 'POST', body: JSON.stringify(body) }, 'gpuCount' in body && typeof body.gpuCount==='number' && body.gpuCount>8192 ? 120000 : 15000),
  createProjectFile: (project: Project) =>
    request<Project>('/api/projects/import', { method: 'POST', headers: { 'x-aidc-import-id': project.id }, body: JSON.stringify(project) }, 120_000),
  /** `before: 'template-reset'` — this save replaces the whole design; the server keeps what it replaces as a 'pre-reset' version. */
  async saveProject(p: Project, baseRevision: string | null, publishingFile = false, saveReceipt?: string, before?: 'template-reset') {
    await session.lockAcquisitions[p.id];
    const headers = { ...saveHeaders(p.id, baseRevision), ...(publishingFile ? { 'x-aidc-import-id': p.id } : {}),
      ...(saveReceipt ? { 'x-aidc-save-receipt': saveReceipt } : {}), ...(before ? { 'x-aidc-before': before } : {}),
    };
    return request<Project>(`/api/projects/${encodeURIComponent(p.id)}`, { method: 'PUT', body: JSON.stringify(p), headers }, publishingFile ? 120_000 : 15_000);
  },
  async restoreProjectFile(project: Project, revision: string) {
    const { project: saved } = await request<{ project: Project }>(`/api/projects/${encodeURIComponent(project.id)}/restore-file`, {
      method: 'POST', headers: saveHeaders(project.id, revision), body: JSON.stringify(project),
    }, 120_000);
    return saved;
  },
  // v2-2: recoverable delete (moves to the server trash); the lock token goes along when this tab holds the edit lock
  deleteProject: (id: string) =>
    request<unknown>(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE', headers: session.lockTokens[id] ? { 'x-aidc-lock': session.lockTokens[id] } : {} }),
  listTrash: () => request<TrashEntry[]>('/api/projects/trash'),
  // backlog T3 (8): permanent removal — every entry, or entries deleted more than `olderThanDays` days ago (the UI confirms first)
  purgeTrash: (olderThanDays?: number) =>
    request<{ removed: number; entries: string[] }>(`/api/projects/trash${olderThanDays !== undefined ? `?olderThanDays=${encodeURIComponent(String(olderThanDays))}` : ''}`, { method: 'DELETE' }, 30000),
  restoreTrash: (entry: string) =>
    request<{ project: Project; originalId: string; renamedId: boolean; renamedName: boolean }>(`/api/projects/trash/${encodeURIComponent(entry)}/restore`, { method: 'POST' }, 30000),
  // S3: catalog (builtin ∪ library merged) and the server-global library (data/catalog/custom.json)
  getCatalog: () => request<{ items: CatalogItem[]; cables: CableType[] }>('/api/catalog'),
  // revision: of the library as it is on the server — a save is made on it (putCatalogLibrary)
  getCatalogLibrary: () => request<CatalogLibrary & { file?: string; loadError?: string[]; revision?: string }>('/api/catalog/custom', {}, 8000),
  inferenceXBaseline: () => request<InferenceXBaseline>('/api/inferencex/baseline'),
  syncInferenceXBaseline: (revision?: string) => request<{ revision: string; baseline?: InferenceXBaseline }>(`/api/inferencex/baseline/sync${revision ? `?revision=${encodeURIComponent(revision)}` : ''}`),
  importInferenceXBaseline: () => request<{ imported: number; models: { model: string; error?: string }[] }>(
    '/api/inferencex/baseline/refresh', { method: 'POST' }, 90_000,
  ),
  inferenceXBenchmarks: (presetId: string, refresh = false) => request<{ model: string; rows: InferenceXPublicRow[]; fetchedAt: string; cached: boolean }>(`/api/inferencex/benchmarks?presetId=${encodeURIComponent(presetId)}${refresh ? '&refresh=true' : ''}`, {}, 20000),
  inferenceXAgenticBenchmarks: (presetId: string) => request<{ model: string; rows: InferenceXPublicRow[]; fetchedAt: string; cached: boolean }>(`/api/inferencex/benchmarks?presetId=${encodeURIComponent(presetId)}&sequence=agentic-traces`, {}, 20000),
  // polish v2 2차: the current project and its lock token go along — the server refuses (423) while another holder has that project's lock
  // revision: the revision of the library this save was made from (If-Match). The server refuses (412) a save made on a revision
  // that is no longer current, with the library as it is; the store merges the two and saves once more (appStore putLibraryMerged).
  putCatalogLibrary: async (lib: CatalogLibrary, projectId?: string, revision?: string) => {
    const put = (token: string | undefined) =>
      request<CatalogLibrary & { file?: string; revision?: string }>('/api/catalog/custom', {
        method: 'PUT',
        body: JSON.stringify(lib),
        headers: {
          ...(projectId ? { 'x-aidc-project': projectId, ...(token ? { 'x-aidc-lock': token } : {}) } : {}),
          ...(revision ? { 'if-match': `"${revision}"` } : {}),
        },
      });
    const sent = projectId ? session.lockTokens[projectId] : undefined;
    try {
      return await put(sent);
    } catch (e) {
      // QA backlog (catalog lens): this tab's first edit acquires the project lock asynchronously, so "Register → Server library" could
      // leave before the token arrived and be refused (423) by its own lock. Wait briefly for this tab's token and retry once; a lock
      // held by another client still fails (the server checks the token).
      if ((e as { status?: number }).status !== 423 || !projectId) throw e;
      for (let i = 0; i < 15 && session.lockTokens[projectId] === sent; i++) await new Promise((r) => setTimeout(r, 100));
      const token = session.lockTokens[projectId];
      if (!token || token === sent) throw e;
      return put(token);
    }
  },
  // storage settings (GET/PUT /api/settings/data-dir): where the project store lives on this server
  getDataDirSettings: () => request<DataDirSettings>('/api/settings/data-dir'),
  browseDirs: (path?: string) =>
    request<{ path: string; parent: string | null; dirs: { name: string; path: string }[] }>(`/api/settings/browse${path ? `?path=${encodeURIComponent(path)}` : ''}`),
  setDataDirSettings: (dataDir: string | null) =>
    request<{ ok: true; dataDir?: string; cleared?: boolean; restartRequired: boolean; envPrecedence: boolean }>('/api/settings/data-dir', {
      method: 'PUT',
      body: JSON.stringify({ dataDir }),
    }),
  exportBundle: (format: ExportFormat, project: Project, analysis: ProjectAnalysis | null) =>
    request<Blob>(`/api/export/${format}`, { method: 'POST', body: JSON.stringify({ project, analysis }) }, 120000),
};

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function downloadText(text: string, filename: string, type = 'text/plain') {
  downloadBlob(new Blob([text], { type }), filename);
}
