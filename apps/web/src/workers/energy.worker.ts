import {prepareEnergy,runEnergy,energySnapshot,resolveCatalog,setActiveCatalog,type Project,type CatalogLibrary,type EnergySettings,type EnergyNetworkInput} from '@aidc/core';
let prepared:ReturnType<typeof prepareEnergy>|null=null;
self.onmessage=(event:MessageEvent<{kind:'run';project:Project;settings:Partial<EnergySettings>;network:EnergyNetworkInput;library:CatalogLibrary}|{kind:'select';index:number;request:number}>)=>{
 const data=event.data;
 try{
  if(data.kind==='run'){
   setActiveCatalog(resolveCatalog(data.project,data.library));const start=performance.now();prepared=prepareEnergy(data.project,data.settings,data.network);
   const result=runEnergy(prepared,(completed,total)=>self.postMessage({kind:'progress',completed,total}));self.postMessage({kind:'done',result,elapsedMs:performance.now()-start});
  }else if(prepared){const index=Math.max(0,Math.min(prepared.settings.durationHours-1,Math.floor(data.index)));self.postMessage({kind:'selected',index,request:data.request,hydraulics:energySnapshot(prepared,index,true).hydraulics});}
 }catch(error){self.postMessage({kind:'error',error:error instanceof Error?error.message:String(error)});}
};
