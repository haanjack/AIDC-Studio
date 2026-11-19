import {buildHallPrims,hallHeightProfile,resolveCatalog,setActiveCatalog,type Project,type ProjectAnalysis,type CatalogLibrary} from '@aidc/core';
self.onmessage=(event:MessageEvent<{project:Project;hallId:string;analysis:ProjectAnalysis|null;library:CatalogLibrary}>)=>{
 const {project,hallId,analysis,library}=event.data;
 try {
  setActiveCatalog(resolveCatalog(project,library));
  const hall=project.halls.find(h=>h.id===hallId)!;
  self.postMessage({profile:hallHeightProfile(hall,buildHallPrims(project,analysis,{hallId}).prims)});
 } catch(error) {self.postMessage({error:String(error)});}
};
