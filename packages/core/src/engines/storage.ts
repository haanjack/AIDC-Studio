import type {CatalogItem,Project} from '../model/types.ts';
import {findCatalogItem} from '../catalog/catalog.ts';
import {resolveCatalog,withCatalog} from '../catalog/registry.ts';

export interface StorageRequirements {
  datasetTB:number;
  checkpointTB:number;
  retainedCheckpoints:number;
  replicas:number;
  concurrentJobs:number;
  readGBpsPerJob:number;
  checkpointWindowS:number;
}

export const DEFAULT_STORAGE_REQUIREMENTS:StorageRequirements={datasetTB:0,checkpointTB:0,retainedCheckpoints:1,replicas:1,concurrentJobs:1,readGBpsPerJob:0,checkpointWindowS:60};

function storagePorts(item:CatalogItem,fabric:'storage'|'frontend'){
 const ports=item.compute;
 return fabric==='storage'?{count:ports?.storagePorts??0,rate:ports?.storagePortGbps??0}:{count:ports?.frontendPorts??0,rate:ports?.frontendPortGbps??0};
}

export function sizeStorage(requirements:StorageRequirements,catalogId='storage-rack-afa',fabric:'storage'|'frontend'='storage') {
  const {datasetTB,checkpointTB,retainedCheckpoints,replicas,concurrentJobs,readGBpsPerJob,checkpointWindowS}=requirements;
  if(![datasetTB,checkpointTB,readGBpsPerJob].every(v=>Number.isFinite(v)&&v>=0)||
    ![retainedCheckpoints,replicas,concurrentJobs].every(v=>Number.isSafeInteger(v)&&v>=1)||!Number.isFinite(checkpointWindowS)||checkpointWindowS<=0) return null;
  const item=findCatalogItem(catalogId),storage=item?.storage;
  if(!item||!storage||storage.usableTB<=0) return null;
  const ports=storagePorts(item,fabric);
  const linkGBps=ports.count*ports.rate/8;
  const rackGBps=Math.min(storage.throughputGBps,linkGBps);
  if(rackGBps<=0)return null;
  const usableTB=(datasetTB+checkpointTB*retainedCheckpoints*concurrentJobs)*replicas;
  const readGBps=readGBpsPerJob*concurrentJobs;
  const writeGBps=checkpointTB*1000*concurrentJobs*replicas/checkpointWindowS;
  const totalGBps=readGBps+writeGBps;
  const racks=Math.max(Math.ceil(usableTB/storage.usableTB),Math.ceil(totalGBps/rackGBps));
  if(!Number.isSafeInteger(racks))return null;
  return {racks,usableTB,readGBps,writeGBps,totalGBps,rackGBps,ports:racks*ports.count,fabric};
}

/** Compare requested simultaneous reads and writes with installed rack capacity and link ratings. */
export function storageDemandGaps(project:Project){
 return withCatalog(resolveCatalog(project),()=>project.halls.flatMap(hall=>{
  if(!hall.storageRequirements)return [];
  const items=project.equipment.filter(e=>e.hallId===hall.id).flatMap(e=>findCatalogItem(e.catalogId)??[]);
  const compute=items.filter(item=>item.category==='gpu-rack');
  const fabric=project.network.storage.enabled&&compute.length>0&&compute.every(i=>(i.compute?.storagePorts??0)>0)?'storage':'frontend';
  const demand=sizeStorage(hall.storageRequirements,undefined,fabric);
  if(!demand)return [];
  let capacityTB=0,storageGBps=0,clientGBps=0;
  for(const item of items){
   const ports=storagePorts(item,fabric),linkGBps=ports.count*ports.rate/8;
   if(item.storage){capacityTB+=item.storage.usableTB;storageGBps+=Math.min(linkGBps,item.storage.throughputGBps);}
   if(item.category==='gpu-rack')clientGBps+=linkGBps;
  }
  const capacityShortTB=Math.max(0,demand.usableTB-capacityTB);
  const bandwidthShortGBps=Math.max(0,demand.totalGBps-(project.network[fabric].enabled?Math.min(storageGBps,clientGBps):0));
  return capacityShortTB||bandwidthShortGBps?[{hallId:hall.id,capacityShortTB,bandwidthShortGBps}]:[];
 }));
}

/** Inventory totals, not workload-driven sizing or a storage I/O performance model. */
export function summarizeStorage(project:Project) {
  return withCatalog(resolveCatalog(project),()=>{
    let racks=0,rawTB=0,usableTB=0,declaredThroughputGBps=0,storageFrontendGbps=0,gpuStoragePorts=0;
    for(const equipment of project.equipment) {
      const item=findCatalogItem(equipment.catalogId);
      if(item?.storage) {
        racks++;rawTB+=item.storage.rawTB;usableTB+=item.storage.usableTB;declaredThroughputGBps+=item.storage.throughputGBps;
        storageFrontendGbps+=(item.compute?.frontendPorts??0)*(item.compute?.frontendPortGbps??0);
      }
      if(item?.category==='gpu-rack')gpuStoragePorts+=item.compute?.storagePorts??0;
    }
    return {racks,rawTB,usableTB,declaredThroughputGBps,storageFrontendGbps,gpuStoragePorts,workloadIoModelled:false as const};
  });
}
