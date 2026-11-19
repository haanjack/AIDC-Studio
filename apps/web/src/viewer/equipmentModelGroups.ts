import {findCatalogItem,rackSlotMap,type CatalogItem,type EquipmentInstance,type ProjectAnalysis,type RackSlotMap} from '@aidc/core';
export interface EquipmentModelGroup {key:string;item:CatalogItem;instances:EquipmentInstance[];rackMap?:RackSlotMap;detail:boolean;blanking:boolean}
const analysisMaps=new WeakMap<ProjectAnalysis,Map<string,{item:CatalogItem;map:RackSlotMap}>>(),defaultMaps=new WeakMap<CatalogItem,RackSlotMap>();
/** Equipment determines its model. Cable overlays, focus and selection never replace the chassis. */
export function equipmentModelGroups(items:EquipmentInstance[],analysis:ProjectAnalysis|null|undefined,blankingOverride?:boolean,compact=false){
 const loads=new Map(compact?undefined:analysis?.network.rackLoads?.map(l=>[l.rackId,l])),groups=new Map<string,EquipmentModelGroup>();
 const maps=analysis&&!compact?(analysisMaps.get(analysis)??new Map<string,{item:CatalogItem;map:RackSlotMap}>()):undefined;
 if(analysis&&maps)analysisMaps.set(analysis,maps);
 for(const e of items){
  const item=findCatalogItem(e.catalogId);if(!item||item.category==='switch')continue;
  const load=loads.get(e.id);let rackMap:RackSlotMap|undefined;
  if(!compact&&item.category.endsWith('-rack')){
   const cached=maps?.get(e.id);rackMap=cached?.item===item?cached.map:!analysis?defaultMaps.get(item):undefined;
   if(!rackMap){rackMap=rackSlotMap(item,load?.switches,findCatalogItem,{ruCapacity:load?.ruCapacity});if(maps)maps.set(e.id,{item,map:rackMap});else defaultMaps.set(item,rackMap);}
  }
  const detail=!!rackMap,blanking=blankingOverride??e.blanking!==false;
  const key=JSON.stringify([item.id,detail,rackMap,detail?blanking:null]);
  const group=groups.get(key)??{key,item,instances:[],rackMap,detail,blanking};group.instances.push(e);groups.set(key,group);
 }
 return [...groups.values()];
}
