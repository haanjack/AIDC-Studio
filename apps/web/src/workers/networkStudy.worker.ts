import {analyzeProject,resolveCatalog,setActiveCatalog,type CatalogLibrary,type Project} from '@aidc/core';
self.onmessage=(event:MessageEvent<{project:Project;library:CatalogLibrary}>)=>{
  try {
    setActiveCatalog(resolveCatalog(event.data.project,event.data.library));
    self.postMessage({analysis:analyzeProject(event.data.project)});
  }catch(error){self.postMessage({error:String(error)});}
};
