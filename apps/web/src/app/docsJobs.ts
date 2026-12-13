// Deliverable generation jobs of the Docs panel (integration v2 2차, #15). The deployment bundle (cable schedule ≈ 20k rows, IP plan),
// NOS configs, the test kit and the offline export ZIP take ≈ 1.5 s on the reference hall, so they run in workers/docs.worker.ts.
// The same `runDocsJob` is the inline fallback when a module worker cannot be created (tests, old browsers).
import JSZip from 'jszip';
import {
  buildDeployBundle, buildExportFiles, cableRunsCsv, cableRunsHtml, generateNosConfigs, generateTestPlan, networkDeliverableData, netStrings, renderDesignDocumentHtml, resolveCatalog, usesCableRunExport, withCatalog,
  type CatalogLibrary, type CatalogIndex, type DeployFile, type ExportFormat, type Locale, type NosTarget, type Project, type ProjectAnalysis,
} from '@aidc/core';

export type DocsJob =
  | { kind: 'file'; path: string }
  | { kind: 'files'; path: string }
  | { kind: 'nos'; target: NosTarget }
  | { kind: 'tests' }
  | { kind: 'export'; format: ExportFormat }
  | { kind: 'design-html'; thermal?: { maxInletC: number; rciHi: number; rti: number } };

export interface DocsJobInput {
  /** cache key: project id · updatedAt · analysis generatedAt · deliverable locale */
  key: string;
  project?: Project;
  analysis?: ProjectAnalysis | null;
  locale: Locale;
  library?: CatalogLibrary | null;
  job: DocsJob;
  /** top-level folder inside the ZIP (nos / tests) */
  zipRoot?: string;
}

export type DocsJobResult =
  | { type: 'file'; file?: DeployFile }
  | { type: 'html'; html: string }
  | { type: 'zip'; blob: Blob; files: number; verify?: number; single?: number; cross?: number };

export type DocsWorkerRequest = DocsJobInput & { id: number };
export type DocsWorkerResponse = ({ id: number } & DocsJobResult) | { id: number; type: 'error'; message: string };

type Cache = { key: string; project: Project; analysis: ProjectAnalysis | null; locale: Locale; catalog: CatalogIndex; bundle?: { files: DeployFile[]; data: ReturnType<typeof networkDeliverableData> } };
let cache: Cache | null = null;

/** Adopt the job's project (a new key) — returns true when the caller must activate the project's catalog. */
export function adoptDocsInput(input: DocsJobInput): boolean {
  if (input.project && (!cache || cache.key !== input.key)) {
    // resolve the catalog first: a failure here leaves the previous cache intact instead of poisoning the key
    const catalog = resolveCatalog(input.project, input.library ?? null);
    cache = { key: input.key, project: input.project, analysis: input.analysis ?? null, locale: input.locale, catalog };
    return true;
  }
  return false;
}

/** The catalog of the most recently adopted job (null before the first job). */
export function currentDocsCatalog(): CatalogIndex | null {
  return cache?.catalog ?? null;
}

async function zipFiles(files: { path: string; content: string | Uint8Array }[], root?: string): Promise<Blob> {
  const zip = new JSZip();
  for (const f of files) zip.file(root ? `${root}/${f.path}` : f.path, f.content);
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

export async function runDocsJob(input: DocsJobInput): Promise<DocsJobResult> {
  adoptDocsInput(input);
  const c = cache;
  if (!c || c.key !== input.key) throw new Error('docs job: project data missing for this key');
  // every entry point (worker and inline fallback) runs under the job's own catalog
  return withCatalog(c.catalog, () => runDocsJobCached(c, input));
}

async function runDocsJobCached(c: Cache, input: DocsJobInput): Promise<DocsJobResult> {
  const { project, analysis, locale } = c;
  const bundle = () => {
    if (!analysis) throw new Error('docs job: no analysis');
    if (!c.bundle) {
      const data = networkDeliverableData(project, analysis);
      c.bundle = { data, files: buildDeployBundle(project, analysis, { locale, ...data }) };
    }
    return c.bundle;
  };
  const job = input.job;
  if (analysis && usesCableRunExport(analysis)) {
    if (job.kind === 'nos' || job.kind === 'tests') throw new Error(netStrings(locale).largeCableNote);
    if (job.kind === 'file' && (job.path === 'cable-runs.csv' || job.path === 'cable-schedule.html')) {
      const runs = analysis.network.cableRuns;
      const content = job.path === 'cable-runs.csv' ? cableRunsCsv(project, runs) : cableRunsHtml(project, runs, locale);
      return { type:'file', file:{ path:job.path, content, kind:'cable-schedule' } };
    }
  }
  switch (job.kind) {
    case 'design-html': {
      if (!analysis) return { type: 'html', html: '' };
      return { type: 'html', html: renderDesignDocumentHtml(project, analysis, { locale, includeBom: true, thermal: job.thermal }) };
    }
    case 'file':
      return { type: 'file', file: bundle().files.find((f) => f.path === job.path) };
    case 'files': {
      // finish v2 2차 (QA rack-elevations M5): a split document (index + chapters under <base>/) as one ZIP
      const base = job.path.replace(/\.html$/, '');
      const files = bundle().files.filter((f) => f.path === job.path || f.path.startsWith(`${base}/`));
      return { type: 'zip', blob: await zipFiles(files, input.zipRoot), files: files.length };
    }
    case 'nos': {
      const { data } = bundle();
      const files = generateNosConfigs(project, analysis!, data.ipPlan, job.target, { cableSchedule: data.cableSchedule });
      const verify = files.reduce((n, f) => n + (f.content.match(/verify:/g)?.length ?? 0), 0);
      return { type: 'zip', blob: await zipFiles(files, input.zipRoot), files: files.length, verify };
    }
    case 'tests': {
      const { data } = bundle();
      const files = generateTestPlan(project, analysis!, { locale, cableSchedule: data.cableSchedule, ipPlan: data.ipPlan });
      const count = (p: string) => files.filter(f => f.path === p || f.path.endsWith(`/${p}`))
        .reduce((total, file) => total + file.content.split('\n').filter(line => line && !line.startsWith('#')).length, 0);
      return { type: 'zip', blob: await zipFiles(files, input.zipRoot), files: files.length, single: count('inventory/hostfiles/single-leaf.txt'), cross: count('inventory/hostfiles/cross-spine.txt') };
    }
    case 'export': {
      // polish v2 2차 (QA docs #4): same aidc-<format>/ root and DEFLATE level as the server ZIP (apps/server/src/export-zip.ts);
      // engine templates and GLB models live on the server only
      const files = buildExportFiles(project, analysis, job.format);
      const entries = Object.entries(files).map(([path, content]) => ({ path, content }));
      return { type: 'zip', blob: await zipFiles(entries, `aidc-${job.format}`), files: entries.length };
    }
  }
}

export interface DocsWorkerClient {
  run(input: DocsJobInput & { project: Project; analysis: ProjectAnalysis | null }): Promise<DocsJobResult>;
  dispose(): void;
}

/** Worker-backed job runner; the project / analysis are posted once per key (structured clone), then only the job. */
export function createDocsWorkerClient(): DocsWorkerClient {
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('../workers/docs.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
  }
  let seq = 0;
  let sentKey: string | null = null;
  const pending = new Map<number, { resolve: (r: DocsJobResult) => void; reject: (e: Error) => void }>();
  const fail = (msg: string) => {
    for (const p of pending.values()) p.reject(new Error(msg));
    pending.clear();
    worker?.terminate();
    worker = null; // later jobs run inline
    sentKey = null;
  };
  if (worker) {
    worker.onmessage = (ev: MessageEvent<DocsWorkerResponse>) => {
      const m = ev.data;
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.type === 'error') p.reject(new Error(m.message));
      else p.resolve(m);
    };
    worker.onerror = (e) => fail(e.message || 'docs worker failed');
    worker.onmessageerror = () => fail('docs worker message decode failed');
  }
  return {
    run(input) {
      if (!worker) return runDocsJob(input);
      const id = ++seq;
      const fresh = sentKey !== input.key;
      const msg: DocsWorkerRequest = { id, key: input.key, locale: input.locale, job: input.job, zipRoot: input.zipRoot, ...(fresh ? { project: input.project, analysis: input.analysis, library: input.library } : {}) };
      return new Promise<DocsJobResult>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        try {
          worker!.postMessage(msg);
          sentKey = input.key;
        } catch (err) {
          pending.delete(id);
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    },
    dispose() {
      for (const p of pending.values()) p.reject(new Error('docs worker disposed'));
      pending.clear();
      worker?.terminate();
      worker = null;
      sentKey = null;
    },
  };
}
