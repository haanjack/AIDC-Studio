import {findNodeSpec} from './seeds/index.ts';
import {findRackModel,type RackModel,type ComposeOptions} from './compose.ts';
import {resolveCatalog} from './registry.ts';
import type {CatalogItem,Project} from '../model/types.ts';

/** Rehydrate a composed rack without changing the curated catalog or dropping its explicit component positions. */
export function rackConfigurationSeed(item:CatalogItem){
 const nodeId=typeof item.meta?.node==='string'?item.meta.node:item.id==='hgx-b200-air-4x'?'hgx-b200-air-node':undefined;
 const node=nodeId?findNodeSpec(nodeId):undefined;if(!node)return null;
 const declared=typeof item.meta?.rackModel==='string'?findRackModel(item.meta.rackModel):undefined;
 const stored=item.meta?.rackModelSpec as RackModel|undefined;
 const rack=declared??stored??{id:'custom-frame',vendor:'Custom',model:'Custom frame',name:'Custom rack frame',dims:{...item.dims},rackUnits:item.rackUnits??48,weightKg:150,clearance:{...item.clearance},form:'eia-19' as const,cost:{capexUSD:0,installHours:0,leadTimeWeeks:0},source:'user' as const};
 return {node,rack:structuredClone(rack),count:item.compute?.nodesPerRack??Number(item.meta?.nodesPerRack??1),switches:(item.meta?.switches??[]) as {id:string;count:number}[],powerShelves:item.meta?.powerShelves as ComposeOptions['powerShelves'],bbuShelves:item.meta?.bbuShelves as ComposeOptions['bbuShelves'],pdu:item.meta?.pdu as ComposeOptions['pdu'],blanks:Number(item.meta?.blanks??0),positions:(item.meta?.positions??Object.fromEntries(((item.meta?.umap??[]) as {id?:string;u:number}[]).filter(e=>e.id).map(e=>[e.id!,e.u]))) as Record<string,number>};
}
export function validateCustomRackFrame(rack:RackModel){
 const pitch=rack.form==='eia-19'?.04445:.048;
 if(!rack.name.trim()||!Number.isInteger(rack.rackUnits)||rack.rackUnits<1||rack.rackUnits>100||![rack.dims.w,rack.dims.d,rack.dims.h,rack.weightKg].every(Number.isFinite)||rack.dims.w<.45||rack.dims.d<.5||rack.dims.h<rack.rackUnits*pitch||rack.weightKg<0)throw new Error('custom-rack-frame');
}
/** Atomic undoable project change; manual cable edits are retained for the engine to revalidate. */
export function applyRackConfiguration(project:Project,item:CatalogItem,equipmentIds:string[]){
 if(!equipmentIds.length||new Set(equipmentIds).size!==equipmentIds.length||!item.category.endsWith('-rack'))throw new Error('rack-configuration-scope');
 const ids=new Set(equipmentIds);if(project.equipment.filter(e=>ids.has(e.id)).length!==ids.size)throw new Error('rack-configuration-missing');
 const existing=resolveCatalog(project).items.get(item.id);if(existing&&!project.catalogExtensions?.some(i=>i.id===item.id))throw new Error('rack-configuration-builtin');
 if(project.equipment.some(e=>e.catalogId===item.id&&!ids.has(e.id)))throw new Error('rack-configuration-shared');
 const {origin,...clean}=item;void origin;
 project.catalogExtensions=[...(project.catalogExtensions??[]).filter(i=>i.id!==item.id),structuredClone(clean)];
 for(const equipment of project.equipment)if(ids.has(equipment.id))equipment.catalogId=item.id;
}
