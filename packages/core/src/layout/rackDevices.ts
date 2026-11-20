import type {CatalogItem,EquipmentInstance} from '../model/types.ts';
import {findNodeSpec} from '../catalog/seeds/index.ts';
import type {RackSlot,RackSlotMap} from './rackContents.ts';
import {rackMountingProfile,rackDeviceMounting} from './rackMounting.ts';

/** Physical U/OU pitch is authoritative; centering inside the cabinet is a generic placement assumption. */
export function rackMountingFrame(item:CatalogItem,map:RackSlotMap){
 const declaredPitchM=(item.formFactor?.unitPitchMm??(map.unit==='OU'?48:44.45))/1000;
 const cabinetHeightM=Math.max(.001,item.dims.h),pitchM=Math.min(declaredPitchM,cabinetHeightM/Math.max(1,map.totalU));
 const heightM=pitchM*map.totalU,baseM=(cabinetHeightM-heightM)/2;
 const frame={pitchM,declaredPitchM,heightM,baseM,fitted:pitchM<declaredPitchM-1e-8,datum:'generic-centered' as const};
 const mounting=rackMountingProfile(item,frame,map.totalU);
 return {...frame,...(mounting?{mounting}:{})};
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
  const nodeChassis=slot.componentRef?findNodeSpec(slot.componentRef)?.chassisDims:undefined;
  const chassis=component?.dims??nodeChassis;
  const compactHost=['cpu-server','mgmt-server','storage-shelf','storage-controller'].includes(slot.category);
  const fallbackWidth=compactHost&&item.formFactor?.rack==='eia-310-19'?.445:Infinity;
  const widthM=Math.max(.01,Math.min(chassis?.w??fallbackWidth,item.dims.w-.09));
  // Reserve room for installed connectors and service bends. The old generic
  // 35 mm front gap put even a bare QSFP boot outside the cabinet. These are
  // renderer assumptions, not modifications to the catalog chassis dimensions.
  // ORv3 reference: Datum A is 208.94 mm behind the frame front; the guide's
  // chassis face is 18 mm ahead of A (805.5 - 787.5), with an 805 mm body.
  // This advisory IT-gear reference excludes power-shelf geometry.
  const orv3=['orv3','orv3-hpr'].includes(item.formFactor?.rack??''),power=kind==='power';
  const requestedFrontInsetM=power?.13:orv3?.19094:.19,requestedRearInsetM=power?.035:orv3?.07206:.11;
  const genericDepth=orv3&&kind==='server'?.805:item.dims.d*(kind==='server'?.84:kind==='storage'?.88:kind==='network'?.66:power?.58:.04);
  const depthM=Math.max(.005,Math.min(chassis?.d??Math.min(genericDepth,item.dims.d-requestedFrontInsetM-requestedRearInsetM),item.dims.d-.07));
  // A known deep component keeps its existing catalog-bounded depth. Reduce
  // the available service inset and expose that shortfall instead of shortening it.
  const frontInsetM=Math.min(requestedFrontInsetM,Math.max(.035,item.dims.d-depthM-.035));
  const slotHeightM=slot.units*frame.pitchM,heightM=Math.min(slotHeightM,nodeChassis?.h??slotHeightM);
  const baseM=frame.baseM+(slot.uStart-1)*frame.pitchM+(slotHeightM-heightM)/2;
  const depthBasis=chassis?'catalog-bounded' as const:'generic' as const;
  const mounting=frame.mounting?rackDeviceMounting(frame.mounting,{widthM,depthBasis,frontM:item.dims.d/2-frontInsetM,heightM,genericBodyEstimate:!(kind==='network'&&slot.ports)}):undefined;
  return {...rackDeviceIdentity(rackId,slot),slot,kind,widthM,depthM,heightM,baseM,centerM:baseM+heightM/2,frontM:item.dims.d/2-frontInsetM,depthBasis,
   ...(mounting?{mounting}:{}),
   servicePlacement:{basis:power?'generic-power-service-volume':orv3?'orv3-it-gear-reference':'generic-service-volume',requestedFrontInsetM,requestedRearInsetM,frontInsetM,rearInsetM:item.dims.d-frontInsetM-depthM,fits:frontInsetM>=requestedFrontInsetM-1e-9&&item.dims.d-frontInsetM-depthM>=requestedRearInsetM-1e-9}};
 });
 return {frame,devices};
}

/** Rack-local generic body corners → hall-local plan coordinates (z up). No scene or renderer dependency. */
export function rackDeviceCorners(e:EquipmentInstance,device:ReturnType<typeof rackDeviceLayout>['devices'][number]){
 const a=e.rotationDeg*Math.PI/180,c=Math.cos(a),s=Math.sin(a),corners:{x:number;y:number;z:number}[]=[];
 for(const z of [device.baseM,device.baseM+device.heightM])for(const y of [device.frontM-device.depthM,device.frontM])for(const x of [-device.widthM/2,device.widthM/2])corners.push({x:e.position.x+x*c-y*s,y:e.position.y+x*s+y*c,z:(e.elevation??0)+z});
 return corners;
}
