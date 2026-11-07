import {compareCapacityCandidates,resolveCatalog,setActiveCatalog,type CatalogLibrary,type Project} from '@aidc/core';
self.onmessage=(event:MessageEvent<{project:Project;library?:CatalogLibrary|null}>)=>{
  try {
    setActiveCatalog(resolveCatalog(event.data.project,event.data.library??null));
    const candidates=compareCapacityCandidates(event.data.project,progress=>self.postMessage({progress}));
    self.postMessage({candidates});
  } catch(error){self.postMessage({error:error instanceof Error?error.message:'planning-candidates'});}
};
