import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {rackDeviceLayout,rackDevicePortPanel,hybridGpuRegions,hybridNicBracket,compactHostRegions,serverCoolingProfile,HELIOS_REAR_CARTRIDGE,type CatalogItem,type RackSlotMap} from '@aidc/core';
import type {EquipmentModel,ModelPart} from './models.ts';
import {CABLE_APPEARANCE,cableVisualKind,type CablePalette} from './cableAppearance.ts';
import {rackDeviceLabelTexture} from './textures.ts';
import {rackFrontPanelGeometry} from './rackFrontPanelGeometry.ts';
import {serverFaceRelief} from './serverFaceRelief.ts';
import {serverVentZones,perforatedVentMaterial} from './serverVentilation.ts';
import { bevelBox, metricSurfaceUV } from './assets/industrialGeometry.ts';
import { industrialMaterial } from './assets/surfaceMaps.ts';
import { perforatedPanel } from './assets/perforatedPanel.ts';
import { rackCoolantModel } from './rackCoolantModel.ts';
import {rackBlankingLayout} from './rackBlanking.ts';
import {compactHostRelief} from './compactHostRelief.ts';
import {mountingPlate,mountingBolt,rackDeviceMountingRelief} from './rackMountingHardware.ts';
import {rackMountingModel} from './rackMountingModel.ts';
import {networkServiceBand} from './rackNetworkProfile.ts';
import {heliosFaceRelief, heliosRearManifolds, wideRackFrame} from './wideRackDetail.ts';
import {heliosPowerBankSurround, rackPowerShelf} from './rackPowerShelves.ts';

/** Original cabinet with open front/rear inspection. Placement/U map and cable sockets share one source. */
export function rackDetailModel(item:CatalogItem,map:RackSlotMap,lookup:(id:string)=>CatalogItem|undefined,detailed=false,palette:CablePalette=CABLE_APPEARANCE,blanking=true):EquipmentModel{
 const {w,d,h}=item.dims,layout=rackDeviceLayout(item,map,lookup),parts:ModelPart[]=[];
 const rackBlanking=rackBlankingLayout(item,map,lookup,blanking);
 const mounting=rackMountingModel(layout,rackBlanking,detailed);
 const coolantParts=rackCoolantModel(item,layout.devices,lookup,detailed);
 const wideUaloeRack = item.compute?.scaleUp.kind === 'ualink' && map.unit === 'OU';
 const helios = wideUaloeRack && item.asset?.parametricDetail === 'helios-rack';
 const heliosClose = helios && detailed;
 const goldNvl = item.id === 'nvidia-gb200-nvl72' || item.id === 'nvidia-gb300-nvl72' || item.id.startsWith('nvidia-vr-nvl72');
 const heliosManagementBay = layout.devices.find(device => helios && device.slot.category === 'reserved' && device.slot.label === 'MGMT');
 const buckets=new Map<string,{geometries:THREE.BufferGeometry[];color:string;metalness:number}>();
 const labelParts=new Map<string,{text:string;aspect:number;geometries:THREE.BufferGeometry[]}>();
 const ventGeometries:THREE.BufferGeometry[]=[];
 const goldVentGeometries:THREE.BufferGeometry[]=[];
 const hostExteriors:{slotU:number;kind:string;units:number;widthM:number;heightM:number;profile:string;ports:ReturnType<typeof rackDevicePortPanel>['ports'];carrierFaces:number;powerServiceCovers:number}[]=[];
 const managedSwitches:{slotU:number;catalogId?:string;centerM:number;frontM:number;widthM:number;heightM:number;ports:ReturnType<typeof rackDevicePortPanel>['ports']}[]=[];
 const label=(text:string,geometry:THREE.PlaneGeometry)=>{
  const aspect=geometry.parameters.width/geometry.parameters.height;
  const key=JSON.stringify([text,aspect]);
  const batch=labelParts.get(key)??{text,aspect,geometries:[]};
  batch.geometries.push(geometry);
  labelParts.set(key,batch);
 };
 const add=(key:string,color:string,width:number,height:number,depth:number,x:number,y:number,z:number,metalness=.35)=>{
  const bucket=buckets.get(key)??{geometries:[],color,metalness};buckets.set(key,bucket);
  const g=detailed&&(!wideUaloeRack||key!=='port-frame'&&key!=='port-socket')?bevelBox(width,height,depth,.0012):new THREE.BoxGeometry(width,height,depth);g.translate(x,y,z);bucket.geometries.push(g);
 };
 const put=(key:string,color:string,geometry:THREE.BufferGeometry,metalness=.65)=>{const bucket=buckets.get(key)??{geometries:[],color,metalness};bucket.geometries.push(geometry);buckets.set(key,bucket);};
 const networkBand=networkServiceBand(item);
 if (goldNvl) {
  const trays = layout.devices.filter(device => device.slot.category === 'compute-tray' || device.slot.category === 'scaleup-switch-tray');
  if (trays.length) {
   const low = Math.min(...trays.map(tray => tray.baseM)), high = Math.max(...trays.map(tray => tray.baseM + tray.heightM));
   const front = -Math.max(...trays.map(tray => tray.frontM)) - .015;
   for (const side of [-1, 1]) add('nvl-gold-trim', '#c4a375', .015, high-low+.016, .022, side*(w/2-.036), (high+low)/2, front, .64);
   for (const y of [low-.004, high+.004]) add('nvl-gold-trim', '#c4a375', w-.062, .009, .022, 0, y, front, .64);
  }
  const management = layout.devices.filter(device => device.slot.category === 'switch' && device.slot.fabricKey === 'oob');
  if (management.length) {
   const low = Math.min(...management.map(device => device.baseM)), high = Math.max(...management.map(device => device.baseM + device.heightM));
   const halfWidth = Math.max(...management.map(device => device.widthM)) / 2;
   const front = -Math.max(...management.map(device => device.frontM)) - .012;
   for (const side of [-1, 1]) add('nvl-gold-trim', '#c4a375', .012, high-low-.006, .018, side*(halfWidth+.006), (high+low)/2, front, .64);
   for (const y of [low+.003, high-.003]) add('nvl-gold-trim', '#c4a375', 2*halfWidth+.025, .005, .018, 0, y, front, .64);
  }
 }
 if(helios) {
  parts.push(...wideRackFrame(item.dims,detailed,true).parts);
 } else {
 // No opaque front door or center bar in the inspection representation.
 // Keep the rear uprights ahead of the liquid manifold and its mounting channel.
 const rearPostInset=coolantParts.length?.052:.02;
 for(const x of [-w/2+.018,w/2-.018])for(const z of [-d/2+.02,d/2-rearPostInset])add('frame','#27323c',.024,h-.06,.035,x,h/2,z,.25);
 for(const x of [-w/2+.04,w/2-.04])for(const z of [-d/2+.04,d/2-.04])add('feet','#171b1f',.04,.022,.04,x,.011,z,.02);
 if(layout.frame.mounting?.fits)add('frame','#27323c',w,.002,d,0,layout.frame.mounting.deckTopM-.001,0,.25);
 else add('frame','#27323c',w,.035,d,0,.04,0,.25);
 // Roof side entries align with the internal cable gutters instead of a solid plate over the risers.
 // A separate thin roof skin sits above the top equipment space. The deep
 // perimeter folds carry the frame; a 35 mm solid centre slab intersected the
 // uppermost populated device and its connector exits.
 add('frame','#27323c',networkBand?.roofPlateWidthM??w-.09,.002,d,0,h-.0085,0,.25);
 for(const x of [-w/2+.007,w/2-.007])add('frame','#27323c',.014,.035,d,x,h-.025,0,.25);
 for(const z of [-d/2+.0175,d/2-.0175])add('frame','#27323c',w,.035,.035,0,h-.025,z,.25);
 for(const x of [-w/2+.008,w/2-.008])add('shell','#202830',.012,h-.12,d-.08,x,h/2,0);
 // Rear inspection is open too: an opaque cabinet back would bury rear service sockets/cables.
 // Internal front/rear side managers; no management rail projects into the service aisle.
 // EIA network stems use the full reserved side grid. Fixed corner bars/fingers
 // cut through that grid; occupied runs get sidewall retention in the cable layer.
 // GPU returns use the inner gutter plane. Attach the backbone/tabs to the
 // sidewall instead of reaching across that plane with 25 mm fingers.
 const gpuManager=item.category==='gpu-rack',managerInset=gpuManager?.020:.0295;
 if(!networkBand)for(const x of [-w/2+managerInset,w/2-managerInset])for(const z of [-d/2+.12,d/2-.12]){
  add('manager','#151c24',.012,h-.18,.02,x,h/2,z);
  for(let y=.18;y<h-.08;y+=.18)add('manager','#151c24',gpuManager?.012:.025,.012,.055,x,y,z);
 }
 }
 if(item.category==='gpu-rack'&&(detailed||helios)){
  // Recess the diffusers along the inner edge of each front upright.
  for(const [side,name] of [[-1,'left'],[1,'right']] as const){
   const x=side*(w/2-(helios?.052:.036)),z=-d/2+.032;
   add('interior-light-housing','#19232a',.010,h-.28,.020,x,h/2,z,.2);
   add('interior-light-'+name,'#26343c',.003,h-.31,helios?.018:.012,x-side*.006,h/2,z,0);
  }
 }
 const cartridgeVents: THREE.BufferGeometry[] = [];
 if (wideUaloeRack) {
  const trays = layout.devices.filter(device => device.slot.category === 'compute-tray' || device.slot.category === 'scaleup-switch-tray');
  if (trays.length) {
   const low = Math.min(...trays.map(tray => tray.baseM));
   const high = Math.max(...trays.map(tray => tray.baseM + tray.heightM));
   const center = (low + high) / 2, height = high - low, rear = d / 2 - HELIOS_REAR_CARTRIDGE.centerInsetM;
   const width = w * .15, pitch = w * .178;
   for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * pitch, number = String(i + 1).padStart(2, '0');
    add(`ualoe-cartridge-${number}`, heliosClose ? '#29343c' : '#606d77', width, height, HELIOS_REAR_CARTRIDGE.depthM, x, center, rear);
    if (heliosClose) {
     const ventWidth = width - .018, ventHeight = height - .041;
     // The metal screen is separate from the recessed cartridge body so its holes survive GLB export.
     cartridgeVents.push(perforatedPanel(ventWidth,ventHeight,.0055,1_200).translate(x,center,rear+.077));
     for (const side of [-1,1]) add('ualoe-cover-fold','#a2aab0',.008,ventHeight,.006,x+side*(width/2-.006),center,rear+.077,.73);
    } else {
     add('ualoe-rear-cover', '#26343e', width - .021, height - .048, .014, x, center, rear + .067);
    }
    const latchYs = heliosClose ? [low+.043,center,high-.043] : [low+.036,high-.036];
    for (const y of latchYs) {
     if (!helios) {
      add('ualoe-latch-base', '#99a7ae', width * .69, .023, .016, x, y, rear + .079);
      add('ualoe-latch-grip', '#1e2930', width * .61, .014, .025, x, y, rear + .084);
      continue;
     }
     // The blue grip stands off the panel on two end mounts, leaving a finger gap.
     const faceZ = rear + (heliosClose ? .077 : .074);
     const gripWidth = width * .66, gripDepth = .016, gripZ = faceZ + .027;
     const grip = heliosClose ? bevelBox(gripWidth,.022,gripDepth,.005) : new THREE.BoxGeometry(gripWidth,.022,gripDepth);
     put('ualoe-latch-grip','#3c75bf',grip.translate(x,y,gripZ),0);
     for (const end of [-1,1]) {
      const mountX = x + end * gripWidth * .39;
      add('ualoe-latch-base','#8c979e',.020,.025,.022,mountX,y,faceZ + .010,.62);
      if (heliosClose) {
       const fastener = new THREE.CylinderGeometry(.0032,.0032,.0014,10).rotateX(Math.PI / 2);
       put('ualoe-latch-fastener','#192530',fastener.translate(mountX,y,gripZ + gripDepth / 2),.25);
      }
     }
    }
    if (!heliosClose) for (const tray of trays) {
     add('ualoe-seams', '#485963', width - .032, .0025, .004, x, tray.baseM + .012, rear + .075);
    }
    if (typeof document !== 'undefined') {
     const sign = new THREE.PlaneGeometry(width * .75, .016);
     sign.translate(x, center-(heliosClose?.019:0), rear + .079);
     label(`UALoE ${number}`, sign);
    }
   }
   if (heliosClose) {
    parts.push(heliosRearManifolds(item.dims,low,high,add));
    const beamZ = rear + .089, beamY = high - .11, beamW = w*.88;
    for (const offset of [-.030,.030]) add('ualoe-retainer','#aab2b7',beamW,.014,.008,0,beamY+offset,beamZ,.72);
    for (const i of [-2,-1,0,1,2]) {
     const x=i*beamW/4.12;
     add('ualoe-retainer','#aab2b7',.026,.064,.008,x,beamY,beamZ,.72);
     add('ualoe-retainer-bolt','#4a7185',.010,.010,.006,x,beamY,beamZ+.006,.62);
    }
   }
  }
 }
 for(const panel of rackBlanking.panels){
  if (panel.unit === heliosManagementBay?.slot.uStart) continue;
  const {widthM:bw,heightM:bh,centerM:y}=panel,z=-panel.frontM;
  if(panel.mounting){
   const plate=mountingPlate(bw,bh-.001,panel.boltXs!.map(x=>({x,y:0})));plate.translate(0,y,z-.005);put('blanking-panel','#28323b',plate,.25);
   add('blanking-gasket','#0c1319',panel.returnWidthM!,bh,.001,0,y,z-.0025,.02);
   for(const dy of [-bh/2+.002,bh/2-.002])add('blanking-fold','#43505b',panel.returnWidthM!,.003,.007,0,y+dy,z+.0005,.35);
   for(const x of panel.boltXs!)for(const p of mountingBolt(x,y,z-.005,detailed))put('blanking-'+p.kind,p.color,p.geometry,p.metalness);
  }else{
   add('blanking-panel','#28323b',bw,bh-.001,.002,0,y,z-.001,.25);
   add('blanking-gasket','#0c1319',bw,bh,.001,0,y,z+.0007,.02);
   for(const dy of [-bh/2+.002,bh/2-.002])add('blanking-fold','#43505b',bw,.003,.007,0,y+dy,z+.0035,.35);
   for(const x of [-bw/2+.011,bw/2-.011]){
   const g=new THREE.CylinderGeometry(.0023,.0023,.0015,8);g.rotateX(Math.PI/2);g.translate(x,y,z-.003);const bucket=buckets.get('blanking-fastener')??{geometries:[],color:'#8c989f',metalness:.7};bucket.geometries.push(g);buckets.set('blanking-fastener',bucket);
   add('blanking-screw-slot','#1b252d',.0028,.0005,.0004,x,y,z-.0039,.05);
   }
  }
 }
 const heliosSwitchCarrier = (faceWidth: number, height: number, center: number, front: number) => {
  const sideWidth = (w - .09 - faceWidth) / 2;
  if (sideWidth <= .01) return;
  for (const side of [-1, 1]) {
   const x = side * (faceWidth + sideWidth) / 2;
   add('wide-access-carrier', '#37434d', sideWidth - .002, .018, .14, x, center - height / 2 + .01, front + .06, .35);
   add('wide-access-blanking', '#28323b', sideWidth - .004, height, .009, x, center, front - .002, .25);
  }
 };
 if (heliosManagementBay && blanking) {
  // The reference photo shows a narrow central management enclosure. This reserved bay has no scheduled switch or ports.
  const width = .44, height = heliosManagementBay.heightM - .006;
  const y = heliosManagementBay.centerM, z = -heliosManagementBay.frontM;
  heliosSwitchCarrier(width, height, y, z);
  add('helios-management-cover', '#485459', width, height, .018, 0, y, z, .52);
  add('helios-management-inset', '#10181f', width*.83, height*.44, .004, 0, y, z-.01, .16);
  for (const x of [-width*.43, width*.43]) add('helios-management-edge', '#8c989d', .008, height*.64, .006, x, y, z-.011, .54);
 }
 if (helios) heliosPowerBankSurround(layout.devices, w, add);
 for(const device of layout.devices){
  const slot=device.slot;if(['blank','reserved'].includes(slot.category))continue;
  if(slot.catalogId && lookup(slot.catalogId)?.meta?.rackVisual === 'in-rack-cdu'){
   const {widthM:width, heightM:height, depthM:depth, centerM:y, frontM:front}=device;
   const face=-front, rear=face+depth;
   add('in-rack-cdu-chassis','#959fa7',width,height-.003,depth,0,y,face+depth/2,.46);
   add('in-rack-cdu-control-panel','#28323b',width-.023,height-.019,.006,0,y,face-.003);
   add('in-rack-cdu-screen-bezel','#10181f',.104,.061,.004,-.149,y+.019,face-.007,.24);
   add('in-rack-cdu-screen','#366989',.093,.049,.002,-.149,y+.019,face-.010,.09);
   for(const center of [.022,.141]){
    add('in-rack-cdu-pump-panel','#54616a',.106,.101,.004,center,y,face-.007,.42);
    for(let i=0;i<7;i++)add('in-rack-cdu-vent','#161b20',.081,.003,.001,center,y-.034+i*.009,face-.010,.06);
    add('in-rack-cdu-latch','#a1acb4',.035,.008,.007,center,y+.052,face-.012,.53);
   }
   if(typeof document!=='undefined'){
    const name=new THREE.PlaneGeometry(.085,.018);
    name.rotateY(Math.PI).translate(-.149,y-.036,face-.008);
    label('CDU',name);
   }
   add('in-rack-cdu-rear-panel','#4a5760',width-.018,height-.020,.008,0,y,rear+.004,.35);
   continue;
  }
  if (slot.category === 'power-shelf' && (helios || goldNvl)
   && rackPowerShelf(device, helios ? 'helios' : item.rackComposition?.powerShelf?.units === 3 ? 'rubin' : 'gb', detailed, add)) continue;
  const mh=Math.max(.006,device.heightM-.006),faceZ=-device.frontM;
  const network=device.kind==='network',goldTray=goldNvl&&(slot.category==='compute-tray'||slot.category==='scaleup-switch-tray');
  const bodyColor=goldTray?'#a98b62':network?'#536879':device.kind==='power'?'#58616a':device.kind==='server'?'#8b949c':'#36424d';
  const bodyKey=goldTray?`body-gold-${device.kind}`:`body-${device.kind}`;
  const panel=rackDevicePortPanel(item,device,lookup),wall=.002,bodyWidth=device.mounting?.bodyWidthM??device.widthM,faceWidth=device.mounting?.faceWidthM??device.widthM;
  if (heliosClose) heliosFaceRelief(device,panel.ports,item.compute?.gpusPerNode ?? 4,add);
  if (helios && slot.category === 'switch') heliosSwitchCarrier(faceWidth, mh, device.centerM, faceZ);
  // Chassis walls surround a hollow volume. The front plate is perforated using the same port map as the cables.
  for(const x of [-bodyWidth/2+wall/2,bodyWidth/2-wall/2])add(bodyKey,bodyColor,wall,mh,device.depthM,x,device.centerM,faceZ+device.depthM/2);
  for(const y of [-mh/2+wall/2,mh/2-wall/2])add(bodyKey,bodyColor,bodyWidth,wall,device.depthM,0,device.centerM+y,faceZ+device.depthM/2);
  const hybrid=panel.chassis==='hybrid-gpu/1',compact=panel.chassis==='compact-host/1',regions=hybrid?hybridGpuRegions(device,panel.chassisCooling):undefined,host=compact?compactHostRegions(device):undefined;
  if(panel.chassis==='managed-copper/1')managedSwitches.push({slotU:slot.uStart,catalogId:slot.catalogId,centerM:device.centerM,frontM:device.frontM,widthM:device.widthM,heightM:device.heightM,ports:panel.ports});
  if(host)hostExteriors.push({slotU:slot.uStart,kind:device.kind,units:slot.units,widthM:device.widthM,heightM:device.heightM,profile:panel.chassis!,ports:panel.ports,carrierFaces:host.bays.length,powerServiceCovers:host.powerBays.length});
  if(!hybrid&&!compact)add(bodyKey,bodyColor,bodyWidth,mh,wall,0,device.centerM,faceZ+device.depthM-wall/2);
  const ventZones=serverVentZones(device,panel);
  const frontPorts=panel.ports.filter(p=>p.face!=='rear'),brackets=new Map<string,{x:number;z:number;widthM:number;heightM:number}>();
  if (panel.frontBezel === 'dgx-b300') {
   const top = mh/2-.010;
   const bottom = Math.max(-mh*.27, ...frontPorts.map(port => port.z+port.heightM/2+.012));
   const width = faceWidth*.88, height = top-bottom, center = device.centerM+(top+bottom)/2;
   if (height > .03) {
    add('dgx-gold-bezel', '#c5a878', width, height, .009, 0, center, faceZ-.034, .64);
    const screen = new THREE.PlaneGeometry(width-.018, height-.017);
    const uv = screen.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i)*(width-.018)/.0023, uv.getY(i)*(height-.017)/.0023);
    screen.rotateY(Math.PI).translate(0, center, faceZ-.040);
    goldVentGeometries.push(screen);
   }
  }
  if(hybrid)for(const p of frontPorts){const group=frontPorts.filter(other=>(other.bracket??other.name)===(p.bracket??p.name)),r=hybridNicBracket(device,group,panel.chassisCooling);brackets.set(p.bracket??p.name,{...r,widthM:r.widthM-.002,heightM:r.heightM-.002});}
  const face=rackFrontPanelGeometry(faceWidth,mh,[...(hybrid?[...brackets.values(),...regions!.drives]:compact?host!.bays:frontPorts),...ventZones]);face.translate(0,device.centerM,faceZ-.002);
  const faceBucket=buckets.get(bodyKey)!;faceBucket.geometries.push(face);
  if(hybrid){
   // Recessed/perforated cassettes need an open body behind them. Nested fan
   // holes inside a larger service aperture would produce overlapping polygons.
   const fanHoles=regions!.rearFans.filter(f=>!regions!.rearServiceOpenings.some(p=>Math.abs(f.x-p.x)+f.widthM/2<=p.widthM/2&&Math.abs(f.z-p.z)+f.heightM/2<=p.heightM/2));
   const rear=rackFrontPanelGeometry(bodyWidth,mh,[...panel.ports.filter(p=>p.face==='rear'),...fanHoles,...regions!.rearIoOpenings,...regions!.rearAccessOpenings,...regions!.rearServiceOpenings].map(p=>({...p,x:-p.x})));
   rear.rotateY(Math.PI);rear.translate(0,device.centerM,faceZ+device.depthM+.002);faceBucket.geometries.push(rear);
  }
  if(compact){
   const rear=rackFrontPanelGeometry(bodyWidth,mh,[...panel.ports,...host!.rearIoOpenings,...host!.rearVents,...host!.powerBays].map(p=>({...p,x:-p.x})));
   rear.rotateY(Math.PI);rear.translate(0,device.centerM,faceZ+device.depthM+.002);faceBucket.geometries.push(rear);
  }
  for(const vent of ventZones){
   const grille=detailed?perforatedPanel(vent.widthM,vent.heightM):new THREE.PlaneGeometry(vent.widthM,vent.heightM),uv=grille.getAttribute('uv');
   if(!detailed)for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*vent.widthM/.0045,uv.getY(i)*vent.heightM/.0045);
   grille.rotateY(Math.PI);grille.translate(vent.x,device.centerM+vent.z,faceZ-.0025);ventGeometries.push(grille);
   add('vent-backing','#0c141a',vent.widthM,vent.heightM,.002,vent.x,device.centerM+vent.z,faceZ+.009,.05);
  }
  // Air fan cassettes use physical wire guards in rearServerService. The small
  // DLC assist fans retain perforated guards; no air GPU fan wall is added.
  if(hybrid&&panel.chassisCooling==='liquid')for(const fan of regions!.rearFans){
   const grille=detailed?perforatedPanel(fan.widthM,fan.heightM):new THREE.PlaneGeometry(fan.widthM,fan.heightM),uv=grille.getAttribute('uv');
   if(!detailed)for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*fan.widthM/.0045,uv.getY(i)*fan.heightM/.0045);
   grille.translate(fan.x,device.centerM+fan.z,faceZ+device.depthM+.020);ventGeometries.push(grille);
  }
  const relief=compact?compactHostRelief(device,panel,detailed):device.kind==='server'?serverFaceRelief(device,panel,panel.chassisCooling??serverCoolingProfile(item),detailed):[];
  for(const piece of [...relief,...rackDeviceMountingRelief(device,detailed)]){
   piece.geometry.translate(0,device.centerM,faceZ+(piece.face==='rear'?device.depthM:0));const key='server-'+piece.kind+piece.color,bucket=buckets.get(key)??{geometries:[],color:piece.color,metalness:piece.metalness};bucket.geometries.push(piece.geometry);buckets.set(key,bucket);
  }
  if(!hybrid&&!compact&&!device.mounting?.fits){add('ears','#8c969e',.022,Math.min(.08,mh),.018,-device.widthM/2+.008,device.centerM,faceZ-.006,.65);
  add('ears','#8c969e',.022,Math.min(.08,mh),.018,device.widthM/2-.008,device.centerM,faceZ-.006,.65);}
  if(typeof document!=='undefined'){
   const text=`${slot.role?slot.role[0].toUpperCase()+slot.role.slice(1):slot.label} · ${map.unit}${slot.uStart}${slot.units>1?'–'+slot.uEnd:''}`;
   const height=Math.min(.008,mh*.10),width=Math.min(.17,device.widthM*.42),geometry=new THREE.PlaneGeometry(width,height);
   geometry.rotateY(Math.PI);geometry.translate(-device.widthM*.19,device.centerM+(hybrid?-device.heightM*.46:mh/2-height*.65),faceZ-.011);
   label(text,geometry);
   if(panel.chassis==='managed-copper/1')for(const group of [panel.ports.filter(p=>p.name.startsWith('UP')),panel.ports.filter(p=>p.name==='mgmt0')]){
    if(!group.length)continue;const left=Math.min(...group.map(p=>p.x-p.widthM/2)),right=Math.max(...group.map(p=>p.x+p.widthM/2)),caption=group[0].name==='mgmt0'?'MGMT':group[0].portGbps?`UP · ${group[0].portGbps}G`:'UPLINK';
    const sign=new THREE.PlaneGeometry(right-left,.003);sign.rotateY(Math.PI);sign.translate((left+right)/2,device.centerM+mh/2-.003,faceZ-.008);label(caption,sign);
   }
   if(hybrid)for(const [title,y,width] of [[panel.chassisCooling==='liquid'?'GPU TRAY · DLC':'GPU TRAY · AIR',regions!.gpuTray.z+regions!.gpuTray.heightM/2-.003,device.widthM*.42],['RoCE / IB',regions!.nicField.z+regions!.nicField.heightM/2+.006,device.widthM*.40],['CPU / HOST · 1U',regions!.hostTray.z+regions!.hostTray.heightM/2-.004,device.widthM*.40]] as const){
    const sign=new THREE.PlaneGeometry(width,.006);sign.rotateY(Math.PI);sign.translate(0,device.centerM+y,faceZ-.015);label(title,sign);
   }
   if(hybrid&&panel.chassisCooling==='air')for(const [i,fan]of regions!.rearFans.entries()){
    const sign=new THREE.PlaneGeometry(.020,.0038);sign.translate(fan.x,device.centerM+fan.z-fan.heightM*.43,faceZ+device.depthM+.023);label(`FAN ${i+1}`,sign);
   }
  }
  const cages=new Set<string>();
  for(const port of panel.ports){
   const cage=port.cage??port.name;if(cages.has(cage))continue;cages.add(cage);
   const x=port.x,y=device.centerM+port.z,pw=port.widthM,ph=port.heightM,rear=port.face==='rear',mouth=faceZ+(rear?device.depthM:0),inward=rear?-1:1;
   // Four cage walls extend into the open chassis; the dark pocket is recessed, not a block on the face.
   for(const dx of [-pw/2+.0006,pw/2-.0006])add('port-frame','#a6b2bd',.0012,ph,.030,x+dx,y,mouth+inward*.014,.6);
   for(const dy of [-ph/2+.0006,ph/2-.0006])add('port-frame','#a6b2bd',pw,.0012,.030,x,y+dy,mouth+inward*.014,.6);
   add('port-socket','#090f15',pw-.002,ph-.002,.001,x,y,mouth+inward*.030,.1);
   if((hybrid||compact)&&port.form==='rj45'){
    for(let pin=0;pin<8;pin++)add('rj45-contact','#bfa774',.0007,.0006,.006,x+(pin-3.5)*.0012,y-.004,mouth+inward*.008,.75);
   }
  }
  if(network&&slot.ports){
   const role=cableVisualKind(slot.fabric??'',slot.fabricKey),color=palette[role].color;
   add('role-'+role,color,device.widthM*.8,.004,.004,0,device.centerM-mh/2+.006,faceZ-.006,.1);
  }else if(panel.ports.length&&!hybrid&&!compact){
   // Separate front service decks; RDMA cards are centered independently from the host/storage/BMC connectors.
   for(let i=1;i<panel.bands.length;i++){
    const y=device.centerM+(panel.bands[i-1].z+panel.bands[i].z)/2;
    add('io-deck','#202d38',bodyWidth-.015,.002,device.depthM*.65,0,y,faceZ+device.depthM*.325+.01);
   }
   if(typeof document!=='undefined'&&panel.profile==='layered-io')for(const band of panel.bands){
    const geometry=new THREE.PlaneGeometry(device.widthM*.16,.006);geometry.rotateY(Math.PI);geometry.translate(-device.widthM*.39,device.centerM+band.z+(band.role==='scale-out'?.022:.016),faceZ-.014);
    label(band.label,geometry);
   }
  }else if(!panel.ports.length&&!compact){
   // Recessed ventilation and handles distinguish a server chassis from the network port bank.
   const slots=Math.min(18,Math.max(4,Math.floor(device.widthM/.025)));
   for(let i=0;i<slots;i++)add('vent','#141d25',.008,Math.max(.008,mh*.55),.004,(i-(slots-1)/2)*.022,device.centerM,faceZ-.003,.05);
   for(const x of [-device.widthM*.42,device.widthM*.42])add('handles','#a6b2bd',.009,Math.min(.07,mh*.65),.035,x,device.centerM,faceZ-.018,.65);
  }
 }
 if (goldVentGeometries.length) {
  const geometry = mergeGeometries(goldVentGeometries, false)!;
  goldVentGeometries.forEach(g => g.dispose());
  geometry.userData.component = 'dgx-bezel-screen';
  const material = perforatedVentMaterial();
  material.color.set('#d1ae76');
  material.metalness = .48;
  parts.push({geometry, material, tint: false, castShadow: false});
 }
 if(cartridgeVents.length){
  const geometry=mergeGeometries(cartridgeVents,false)!;
  cartridgeVents.forEach(g=>g.dispose());
  geometry.userData.component='ualoe-perforation';
  const material=new THREE.MeshStandardMaterial({color:'#cbd0d3',metalness:.48,roughness:.46});
  parts.push({geometry,material,tint:false,castShadow:false});
 }
 for(const [key,bucket] of buckets){
  const prepared=bucket.geometries.map(g=>g.index?g.toNonIndexed():g);
  const geometry=mergeGeometries(prepared,false);new Set([...prepared,...bucket.geometries]).forEach(g=>g.dispose());
  if(geometry)geometry.userData.component=key;
  if(geometry&&mounting.state&&(key==='frame'||key.startsWith('server-mount-')||key.startsWith('blanking-')))geometry.userData.aidcRackMounting={...mounting.state,component:key};
  if(geometry&&key==='frame'&&networkBand)geometry.userData.aidcNetworkCableEntries={schema:'aidc.network-cable-entries/1',...networkBand};
  if(geometry&&key.startsWith('body-')&&hostExteriors.some(d=>'body-'+d.kind===key))geometry.userData.aidcHostExterior={schema:'aidc.host-exterior/1',basis:'generic-host-exterior',devices:hostExteriors.filter(d=>'body-'+d.kind===key),scope:'Exterior carrier blanks and closed power-service covers; no added drive/PSU inventory, capacity or manufacturer CAD claim.'};
  if(geometry&&key==='body-network'&&managedSwitches.length)geometry.userData.aidcManagedSwitchExterior={schema:'aidc.managed-switch-exterior/1',basis:'generic-managed-copper',devices:managedSwitches,scope:'Declared access/uplink counts and separate management interface; original generic port locations, not manufacturer CAD or a validated breakout map.'};
  if(geometry&&key.startsWith('blanking-'))geometry.userData.aidcRackBlanking={...rackBlanking,component:key};
  if(geometry&&detailed)metricSurfaceUV(geometry);
  if(geometry){
   const status=key==='tray-status'||/^server-(carrier-status|nic-link-led|power-indicator)/.test(key);
   const interiorLight=key==='interior-light-left'||key==='interior-light-right';
   const fastener=key==='blanking-fastener'||key.startsWith('blanking-mount-');
   const pullHandle=helios&&key==='ualoe-latch-grip';
   const material=pullHandle?new THREE.MeshStandardMaterial({color:bucket.color,roughness:.44}):status?new THREE.MeshStandardMaterial({color:bucket.color,emissive:bucket.color,emissiveIntensity:.65,roughness:.4,metalness:0}):detailed&&!interiorLight?industrialMaterial(key.startsWith('body-')||['shell','frame','manager','feet'].includes(key)||key.startsWith('blanking-')&&!fastener?'powder':'brushed',bucket.color,bucket.metalness):new THREE.MeshStandardMaterial({color:bucket.color,roughness:.55,metalness:bucket.metalness});
   if(status) material.name='aidc-rack-status-led';
   else if(interiorLight) material.name='aidc-rack-'+key;
   else if(key==='frame'||key==='shell') material.name='aidc-demo-rack-frame';
   else if(key.startsWith('body-')&&!key.startsWith('body-gold-')) material.name='aidc-demo-chassis';
   parts.push({geometry,material,tint:key.startsWith('body-')&&!key.startsWith('body-gold-'),castShadow:!status&&!interiorLight});
  }
 }
 for(const {text,aspect,geometries} of labelParts.values()){
  const geometry=mergeGeometries(geometries,false);
  geometries.forEach(g=>g.dispose());
  if(!geometry)continue;
  geometry.userData.aidcRackCaption=true;
  parts.push({geometry,material:new THREE.MeshBasicMaterial({map:rackDeviceLabelTexture(text,aspect),toneMapped:false}),tint:false,castShadow:false});
 }
 if(ventGeometries.length){const geometry=mergeGeometries(ventGeometries,false);ventGeometries.forEach(g=>g.dispose());if(geometry){if(detailed)metricSurfaceUV(geometry);parts.push({geometry,material:detailed?industrialMaterial('brushed','#9da8b0',.65):perforatedVentMaterial(),tint:false,castShadow:detailed});}}
 parts.push(...coolantParts);
 parts.push(...mounting.parts);
 return {parts,source:'procedural',dims:{w,d,h},rackBlanking,...(mounting.state?{rackMounting:mounting.state}:{})};
}
