import {compareHeliosCduLayouts,resolveCatalog,withCatalog,type CduRouteObjective,type CatalogLibrary,type Project} from '@aidc/core';

self.onmessage=(event:MessageEvent<{project:Project;hallId:string;library:CatalogLibrary;objective?:CduRouteObjective}>)=>{
 const {project,hallId,library,objective}=event.data;
 try{
  const comparison=withCatalog(resolveCatalog(project,library),()=>compareHeliosCduLayouts(project,hallId,true,objective));
  self.postMessage({comparison});
 }catch(error){
  self.postMessage({error:error instanceof Error?error.message:String(error)});
 }
};
