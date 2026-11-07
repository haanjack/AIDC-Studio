import type {CatalogItem,EquipmentInstance} from '../model/types.ts';
import type {RackSlot,RackSlotMap} from './rackContents.ts';

/** Physical U/OU pitch is authoritative; centering inside the cabinet is a generic placement assumption. */
export function rackMountingFrame(item:CatalogItem,map:RackSlotMap){
 const declaredPitchM=(item.formFactor?.unitPitchMm??(map.unit==='OU'?48:44.45))/1000;
 const cabinetHeightM=Math.max(.001,item.dims.h),pitchM=Math.min(declaredPitchM,cabinetHeightM/Math.max(1,map.totalU));
 const heightM=pitchM*map.totalU,baseM=(cabinetHeightM-heightM)/2;
 return {pitchM,declaredPitchM,heightM,baseM,fitted:pitchM<declaredPitchM-1e-8,datum:'generic-centered' as const};
}
export type RackDeviceKind='server'|'network'|'storage'|'power'|'passive';
export function rackDeviceKind(slot:RackSlot):RackDeviceKind{
 if(['gpu-node','compute-tray','cpu-server','mgmt-server'].includes(slot.category))return 'server';
 if(['switch','scaleup-switch-tray','patch-panel'].includes(slot.category))return 'network';
 if(['storage-shelf','storage-controller'].includes(slot.category))return 'storage';
 if(slot.category==='power-shelf')return 'power';
 return 'passive';
}
/** Composition IDs survive U moves. Legacy node IDs are derived; fallback slot IDs are explicitly position-bound. */
export function rackDeviceIdentity(rackId:string,slot:RackSlot){
 const basis=slot.componentId?'component':slot.nodeIndex!==undefined?'node':'position';
 const key=JSON.stringify([rackId,basis,slot.componentId??slot.nodeIndex??slot.uStart]);
 return {key,basis};
}
/** One generic device body used by the inspector elevation, fallback 3D relief, selected-slot overlay and cable terminals. */
export function rackDeviceLayout(item:CatalogItem,map:RackSlotMap,lookup:(id:string)=>CatalogItem|undefined=()=>undefined,rackId=''){
 const frame=rackMountingFrame(item,map);
 const devices=map.slots.map(slot=>{
  const kind=rackDeviceKind(slot),component=slot.catalogId?lookup(slot.catalogId):undefined;
  const widthM=Math.max(.01,Math.min(component?.dims.w??Infinity,item.dims.w-.09));
  const depthM=Math.max(.005,Math.min(component?.dims.d??item.dims.d*(kind==='server'?.84:kind==='storage'?.88:kind==='network'?.66:kind==='power'?.58:.04),item.dims.d-.07));
  const heightM=slot.units*frame.pitchM,baseM=frame.baseM+(slot.uStart-1)*frame.pitchM;
  return {...rackDeviceIdentity(rackId,slot),slot,kind,widthM,depthM,heightM,baseM,centerM:baseM+heightM/2,frontM:item.dims.d/2-.035,depthBasis:component?'catalog-bounded' as const:'generic' as const};
 });
 return {frame,devices};
}

/** Rack-local generic body corners → hall-local plan coordinates (z up). No scene or renderer dependency. */
export function rackDeviceCorners(e:EquipmentInstance,device:ReturnType<typeof rackDeviceLayout>['devices'][number]){
 const a=e.rotationDeg*Math.PI/180,c=Math.cos(a),s=Math.sin(a),corners:{x:number;y:number;z:number}[]=[];
 for(const z of [device.baseM,device.baseM+device.heightM])for(const y of [device.frontM-device.depthM,device.frontM])for(const x of [-device.widthM/2,device.widthM/2])corners.push({x:e.position.x+x*c-y*s,y:e.position.y+x*s+y*c,z:(e.elevation??0)+z});
 return corners;
}
