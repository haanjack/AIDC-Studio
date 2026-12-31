import { analyzeJointPd, type JointSettings, analyzeControlledPdComparison, analyzeInferenceWorkloadPareto, analyzePdPowerStudy, analyzePdSizing, analyzeWorkloadScenarios, resolveCatalog, setActiveCatalog, type CatalogLibrary, type ControlledPdReport, type InferenceWorkloadParetoReport, type InferenceXBaseline, type PdPowerReport, type PdSizingReport, type Project, type WorkloadBlueprint } from '@aidc/core';

type StudyContext = { project: Project; library: CatalogLibrary; benchmarkBaseline?: InferenceXBaseline };
export type WorkloadStudyRequest = StudyContext & (
  { kind: 'trial'; alternatives: WorkloadBlueprint[] }
  | { kind: 'pareto'; workload: WorkloadBlueprint }
  | { kind: 'pd-sizing'; workload: WorkloadBlueprint }
  | { kind: 'controlled-pd'; workload: WorkloadBlueprint; concurrentRequests: number }
  | { kind: 'joint'; workload: WorkloadBlueprint; peakLimitKW: number; storageHallId: string; settings: JointSettings }
  | { kind: 'pd-power'; workload: WorkloadBlueprint; peakLimitKW: number; storageHallId?: string; accounting?: 'service' | 'queue' | 'full' }
);
export type ParetoStudyResult = { report?: InferenceWorkloadParetoReport; error?: string };
export type PdSizingStudyResult = { report?: PdSizingReport; error?: string };
export type ControlledPdStudyResult = { report?: ControlledPdReport; error?: string };
export type PdPowerStudyResult = { joint?: ReturnType<typeof analyzeJointPd>; report?: PdPowerReport; error?: string };

self.onmessage = ({ data }: MessageEvent<WorkloadStudyRequest>) => {
  try {
    setActiveCatalog(resolveCatalog(data.project, data.library));
    if (data.kind === 'pareto') {
      const report = analyzeInferenceWorkloadPareto(data.project, data.workload, undefined, data.benchmarkBaseline);
      // The panel renders the frontier and the current point. Keep other candidates in the worker.
      if (report) for (const series of report.series) series.points = series.points.filter(point => point.selectedTopology);
      self.postMessage({ report } satisfies ParetoStudyResult);
    } else if (data.kind === 'pd-sizing') {
      const report = analyzePdSizing(data.project, data.workload, data.benchmarkBaseline);
      self.postMessage({ report } satisfies PdSizingStudyResult);
    } else if (data.kind === 'controlled-pd') {
      const report = analyzeControlledPdComparison(data.project, data.workload, data.concurrentRequests);
      self.postMessage({ report } satisfies ControlledPdStudyResult);
    } else if (data.kind === 'joint') {
      const joint = analyzeJointPd(data.project, data.workload, data.peakLimitKW, data.storageHallId, data.settings);
      self.postMessage({ joint } satisfies PdPowerStudyResult);
    } else if (data.kind === 'pd-power') {
      const report = analyzePdPowerStudy(data.project, data.workload, data.peakLimitKW, data.storageHallId, data.accounting);
      self.postMessage({ report } satisfies PdPowerStudyResult);
    } else {
      self.postMessage({ results: analyzeWorkloadScenarios(data.project, data.alternatives, data.benchmarkBaseline) });
    }
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
