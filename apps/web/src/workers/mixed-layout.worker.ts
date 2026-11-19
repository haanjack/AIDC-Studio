/// <reference lib="webworker" />
import { buildMixedScalableUnitHall, resolveCatalog, setActiveCatalog, type CatalogLibrary, type Project } from '@aidc/core';
export type MixedLayoutResponse =
  | {result:ReturnType<typeof buildMixedScalableUnitHall>}
  | {error:string};
self.onmessage=({data}:MessageEvent<{project:Project;hallId:string;library:CatalogLibrary}>)=>{
 try{
  setActiveCatalog(resolveCatalog(data.project,data.library));
  self.postMessage({result:buildMixedScalableUnitHall(data.project,data.hallId)} satisfies MixedLayoutResponse);
 }catch(e){self.postMessage({error:(e as Error).message} satisfies MixedLayoutResponse);}
};
