import {simulateHydraulics,resolveCatalog,setActiveCatalog,type CatalogLibrary,type Project,type HydraulicSettings} from '@aidc/core';
self.onmessage=(event:MessageEvent<{project:Project;hallId:string;settings:HydraulicSettings;library:CatalogLibrary}>)=>{
 const {project,hallId,settings,library}=event.data;
 try{setActiveCatalog(resolveCatalog(project,library));const start=performance.now();const result=simulateHydraulics(project,hallId,settings);self.postMessage({result,elapsedMs:performance.now()-start});}
 catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)});}
};
