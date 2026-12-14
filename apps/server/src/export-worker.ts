import { parentPort, workerData } from 'node:worker_threads';
import { analyzeProject, resolveCatalog, withCatalog, type CatalogLibrary, type ExportFormat, type InferenceXBaseline, type Project, type ProjectAnalysis } from '../../../packages/core/src/index.ts';
import { buildExportZip } from './export-zip.ts';

// Makes an export bundle off the server's main event loop (export.ts runExportJob).
// Messages: { ok: true, buffer, filename } | { ok: false, status, message }.
type Input = {
  project: Project;
  format: ExportFormat;
  library: CatalogLibrary | null;
  baseline?: InferenceXBaseline;
  templatesRoot: string;
  modelsDir: string;
};
const { project, format, library, baseline, templatesRoot, modelsDir } = workerData as Input;

async function main(): Promise<void> {
  // the worker has its own module instance of core: the project's effective catalog — builtin ∪ library ∪ project extensions —
  // is resolved here
  const catalog = resolveCatalog(project, library);
  // The analysis the bundle is built from. One the engines cannot make is not fatal: a bundle that needs none is made without it.
  let analysis: ProjectAnalysis | null = null;
  try {
    analysis = withCatalog(catalog, () => analyzeProject(project, baseline));
  } catch {
    analysis = null;
  }
  const { buffer, filename } = await buildExportZip(project, analysis, format, { templatesRoot, modelsDir, catalog });
  // an ArrayBuffer of its own, exactly the bundle: handed over, not copied
  const out = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  parentPort!.postMessage({ ok: true, buffer: out, filename }, [out]);
}

main().catch((e: unknown) => {
  const message = e instanceof Error ? e.message : String(e);
  parentPort!.postMessage({ ok: false, status: 500, message });
});
