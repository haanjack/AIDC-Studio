import {findCatalogItem,rackSlotMap,type CatalogItem,type EquipmentInstance,type ProjectAnalysis,type RackSlotMap} from '@aidc/core';
import {cableVisualKind} from './cableAppearance.ts';
type ReferenceExterior = NonNullable<CatalogItem['asset']>['referenceExterior'];
export interface EquipmentModelGroup {key:string;item:CatalogItem;instances:EquipmentInstance[];rackMap?:RackSlotMap;detail:boolean;blanking:boolean;directHose:boolean;reference?:ReferenceExterior}
const analysisMaps=new WeakMap<ProjectAnalysis,Map<string,{item:CatalogItem;map:RackSlotMap}>>(),defaultMaps=new WeakMap<CatalogItem,RackSlotMap>();
/** Visual equivalence key for a rack U-map: omits per-rack planning metadata (podId, plane, clusterId, descriptions) that never alters 3D geometry, labels, LEDs, or inspection slots. */
function visualRackKey(map?:RackSlotMap){
 if(!map)return undefined;
 return {
  unit:map.unit,
  totalU:map.totalU,
  slots:map.slots.map(s=>({
   uStart:s.uStart,uEnd:s.uEnd,units:s.units,category:s.category,label:s.label,
   catalogId:s.catalogId,componentId:s.componentId,componentRef:s.componentRef,
   nodeIndex:s.nodeIndex,role:s.role,fabricKey:s.fabricKey,
   fabricKind:s.category==='switch'?cableVisualKind(s.fabric??'',s.fabricKey):undefined,
   ports:s.ports,side:s.side,
  })),
 };
}
/** Equipment determines its model. Cable overlays, focus and selection never replace the chassis. */
export function equipmentModelGroups(items:EquipmentInstance[],analysis:ProjectAnalysis|null|undefined,blankingOverride?:boolean,compact=false,directHoseCdus?:ReadonlySet<string>){
 const loads=new Map(analysis?.network.rackLoads?.map(l=>[l.rackId,l])),groups=new Map<string,EquipmentModelGroup>();
 const maps=analysis?(analysisMaps.get(analysis)??new Map<string,{item:CatalogItem;map:RackSlotMap}>()):undefined;
 if(analysis&&maps)analysisMaps.set(analysis,maps);
 for(const e of items){
  const item=findCatalogItem(e.catalogId);if(!item||item.category==='switch')continue;
  const load=loads.get(e.id);let rackMap:RackSlotMap|undefined;
  if((!compact||item.asset?.parametricDetail==='helios-rack')&&item.category.endsWith('-rack')){
   const mapKey=compact?JSON.stringify([item.id,load?.ruCapacity,load?.switches]):e.id;
   const cached=maps?.get(mapKey);rackMap=cached?.item===item?cached.map:!analysis?defaultMaps.get(item):undefined;
   if(!rackMap){rackMap=rackSlotMap(item,load?.switches,findCatalogItem,{ruCapacity:load?.ruCapacity});if(maps)maps.set(mapKey,{item,map:rackMap});else defaultMaps.set(item,rackMap);}
  }
  const detail=!!rackMap,blanking=blankingOverride??e.blanking!==false;
  let reference = item.asset?.referenceExterior;
  if (reference?.switchCount !== undefined) {
   const {switchCatalogId, switchCount} = reference;
   const switches = rackMap?.slots.filter(slot => slot.category === 'switch') ?? load?.switches ?? [];
   const count = switches.reduce((sum, device) => sum + ('count' in device ? device.count : 1), 0);
   if (!blanking || count !== switchCount || switches.some(device => device.catalogId !== switchCatalogId)) reference = undefined;
  }
  const directHose=item.category==='cdu'&&!!directHoseCdus?.has(e.id);
  const key=JSON.stringify([item.id,detail,visualRackKey(rackMap),detail?blanking:null,directHose,reference?.glb]);
  const group=groups.get(key)??{key,item,instances:[],rackMap,detail,blanking,directHose,reference};group.instances.push(e);groups.set(key,group);
 }
 return [...groups.values()];
}
