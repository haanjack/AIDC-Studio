import {analyzeProject,resolveCatalog,setActiveCatalog,type Project,type CatalogLibrary} from '@aidc/core';
self.onmessage=(event:MessageEvent<{project:Project;library:CatalogLibrary;revision:number}>)=>{
 const {project,library,revision}=event.data;
 try {
  setActiveCatalog(resolveCatalog(project,library));
  const started=performance.now(),analysis=analyzeProject(project);
  self.postMessage({projectId:project.id,revision,analysis,elapsedMs:performance.now()-started});
 } catch(error) {self.postMessage({projectId:project.id,revision,error:String(error)});}
};
