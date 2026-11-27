import {
  analyzeProject, projectTrainingBandwidthStudy, resolveCatalog, setActiveCatalog,
  type CatalogLibrary, type Project, type TrainingBandwidthRequest,
} from '@aidc/core';

export interface NetworkStudyJob {
  project: Project;
  library: CatalogLibrary;
  bandwidth?: { workloadId: string; request: TrainingBandwidthRequest };
}

self.onmessage=(event:MessageEvent<NetworkStudyJob>)=>{
  try {
    const { project, library, bandwidth } = event.data;
    setActiveCatalog(resolveCatalog(project, library));
    self.postMessage(bandwidth
      ? { bandwidth: projectTrainingBandwidthStudy(project, bandwidth.workloadId, bandwidth.request) }
      : { analysis: analyzeProject(project) });
  }catch(error){self.postMessage({error:String(error)});}
};
