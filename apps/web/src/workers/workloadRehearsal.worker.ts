import { rehearseWorkload, resolveCatalog, withCatalog, type CatalogLibrary, type Project, type ProjectAnalysis,
  type RehearsalRequest, type WorkloadBlueprint } from '@aidc/core';

export interface WorkloadRehearsalJob {
  project: Project;
  analysis: ProjectAnalysis;
  workload: WorkloadBlueprint;
  request: RehearsalRequest;
  library: CatalogLibrary;
}
export type WorkloadRehearsalReply = { result: ReturnType<typeof rehearseWorkload> } | { error: string };

self.onmessage = ({ data }: MessageEvent<WorkloadRehearsalJob>) => {
  const { project, analysis, workload, request, library } = data;
  try {
    self.postMessage({ result: withCatalog(resolveCatalog(project, library), () => rehearseWorkload(project, analysis, workload, request)) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
