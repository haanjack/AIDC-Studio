import type {CatalogItem,EquipmentInstance} from '../model/types.ts';
import {findNodeSpec} from '../catalog/seeds/index.ts';
import {rackChassisFitsDepth,rackUnitPitchM,type RackSlot,type RackSlotMap} from './rackContents.ts';
import {rackMountingProfile,rackDeviceMounting} from './rackMounting.ts';

/** Physical U/OU pitch is authoritative; centering inside the cabinet is a generic placement assumption. */
export function rackMountingFrame(item:CatalogItem,map:RackSlotMap){
 const declaredPitchM=rackUnitPitchM(item,map.unit);
 const cabinetHeightM=item.dims.h,pitchM=declaredPitchM;
 const heightM=pitchM*map.totalU,baseM=Math.max(0,(cabinetHeightM-heightM)/2);
 const frame={pitchM,declaredPitchM,heightM,baseM,fitsHeight:heightM<=cabinetHeightM+1e-8,datum:'generic-centered' as const};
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

type DeviceLookup = (id:string)=>CatalogItem|undefined;
const nodeChassisFor = (slot:RackSlot) => slot.componentRef ? findNodeSpec(slot.componentRef)?.chassisDims : undefined;
const catalogChassisFor = (slot:RackSlot,lookup:DeviceLookup) => slot.catalogId ? lookup(slot.catalogId)?.dims : undefined;

/** Estimated rear cartridge envelope from the Helios reference exterior. */
export const HELIOS_REAR_CARTRIDGE = { centerInsetM:.095, depthM:.13 };

export function rackDeviceDepthIssues(item:CatalogItem,map:RackSlotMap,lookup:DeviceLookup){
 return map.slots.flatMap(slot=>{
  const depthM=(catalogChassisFor(slot,lookup)??nodeChassisFor(slot))?.d;
  return depthM!==undefined&&!rackChassisFitsDepth(item.dims.d,depthM)?[{slot,depthM}]:[];
 });
}

/** One generic device body used by the inspector elevation, fallback 3D relief, selected-slot overlay and cable terminals. */
export function rackDeviceLayout(item:CatalogItem,map:RackSlotMap,lookup:DeviceLookup=()=>undefined,rackId=''){
 const frame=rackMountingFrame(item,map);
 if(!frame.fitsHeight)return {frame,devices:[],depthIssues:[]};
 const depthIssues=rackDeviceDepthIssues(item,map,lookup);
 const unmounted=new Set(depthIssues.map(issue=>issue.slot));
 const devices=map.slots.filter(slot=>!unmounted.has(slot)).map(slot=>{
  const kind=rackDeviceKind(slot),nodeChassis=nodeChassisFor(slot);
  const chassis=catalogChassisFor(slot,lookup)??nodeChassis;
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
  const helios=item.asset?.parametricDetail==='helios-rack'&&!chassis;
  const heliosPower=helios&&slot.category==='power-shelf';
  const heliosTray=helios&&(slot.category==='compute-tray'||slot.category==='scaleup-switch-tray');
  const heliosInterface=heliosPower||heliosTray;
  // The OCP exhibit shows the rear power connections just inside the cover and behind the cartridges.
  // These are estimated interface positions in the ORW frame, not individual PSU chassis dimensions.
  const requestedFrontInsetM=power?.13:orv3?.19094:.19;
  const requestedRearInsetM=heliosPower?.075:heliosTray?HELIOS_REAR_CARTRIDGE.centerInsetM+HELIOS_REAR_CARTRIDGE.depthM/2:power?.035:orv3?.07206:.11;
  const genericDepth=orv3&&kind==='server'?.805:item.dims.d*(kind==='server'?.84:kind==='storage'?.88:kind==='network'?.66:power?.58:.04);
  const availableDepth=item.dims.d-requestedFrontInsetM-requestedRearInsetM;
  const depthM=chassis?.d??Math.max(.005,heliosInterface?availableDepth:Math.min(genericDepth,availableDepth));
  const spareDepth=Math.max(0,item.dims.d-depthM);
  const frontInsetM=Math.min(requestedFrontInsetM,Math.max(Math.min(.035,spareDepth),spareDepth-.035));
  const slotHeightM=slot.units*frame.pitchM,heightM=Math.min(slotHeightM,nodeChassis?.h??slotHeightM);
  const baseM=frame.baseM+(slot.uStart-1)*frame.pitchM+(slotHeightM-heightM)/2;
  const depthBasis=chassis?'catalog' as const:heliosInterface?'helios-interface-estimate' as const:'generic' as const;
  const mounting=frame.mounting?rackDeviceMounting(frame.mounting,{widthM,depthBasis,frontM:item.dims.d/2-frontInsetM,heightM,genericBodyEstimate:!(kind==='network'&&slot.ports)}):undefined;
  return {...rackDeviceIdentity(rackId,slot),slot,kind,widthM,depthM,heightM,baseM,centerM:baseM+heightM/2,frontM:item.dims.d/2-frontInsetM,depthBasis,
   ...(mounting?{mounting}:{}),
   servicePlacement:{basis:heliosInterface?'helios-interface-estimate':power?'generic-power-service-volume':orv3?'orv3-it-gear-reference':'generic-service-volume',requestedFrontInsetM,requestedRearInsetM,frontInsetM,rearInsetM:item.dims.d-frontInsetM-depthM,fits:frontInsetM>=requestedFrontInsetM-1e-9&&item.dims.d-frontInsetM-depthM>=requestedRearInsetM-1e-9}};
 });
 return {frame,devices,depthIssues};
}

/** Rack-local generic body corners → hall-local plan coordinates (z up). No scene or renderer dependency. */
export function rackDeviceCorners(e:EquipmentInstance,device:ReturnType<typeof rackDeviceLayout>['devices'][number]){
 const a=e.rotationDeg*Math.PI/180,c=Math.cos(a),s=Math.sin(a),corners:{x:number;y:number;z:number}[]=[];
 for(const z of [device.baseM,device.baseM+device.heightM])for(const y of [device.frontM-device.depthM,device.frontM])for(const x of [-device.widthM/2,device.widthM/2])corners.push({x:e.position.x+x*c-y*s,y:e.position.y+x*s+y*c,z:(e.elevation??0)+z});
 return corners;
}
