import type {CatalogItem,CableType} from '../model/types.ts';
import type {rackDeviceLayout} from './rackDevices.ts';
import {rackPortLayout} from './rackPorts.ts';
import {findNodeSpec} from '../catalog/seeds/index.ts';
import {applyHybridGpuPorts,HYBRID_GPU_CHASSIS,serverCoolingProfile} from './serverChassis.ts';
import {applyCompactHostPorts,COMPACT_HOST_CHASSIS} from './compactServerChassis.ts';
export type PortForm='rj45'|'sfp'|'qsfp'|'osfp'|'pluggable';
export type PortRole='scale-out'|'frontend'|'storage'|'oob'|'network';
export interface DeviceFacePort {name:string;role:PortRole;form:PortForm;x:number;z:number;widthM:number;heightM:number;basis:'generic';face?:'front'|'rear';bracket?:string;cage?:string;logicalLane?:number;logicalLanes?:number;portGbps?:number}
export type RackDevice=ReturnType<typeof rackDeviceLayout>['devices'][number];
const prefix={ 'scale-out':'be',frontend:'fe',storage:'st',oob:'oob',network:'P'} as const;
export function portAddressName(address:string){return address.replace(/^U\d+:/,'').replace(/^N\d+:/,'').replace(/\/\d+$/,'');}
function formFor(speed:number,text=''):PortForm{
 if(/rj.?45|base.?t|cat6/i.test(text))return 'rj45';
 if(/osfp/i.test(text))return 'osfp';if(/qsfp/i.test(text))return 'qsfp';if(/sfp/i.test(text))return 'sfp';
 return speed<=1?'rj45':speed<=25?'sfp':speed<=400?'qsfp':'osfp';
}
export function portOpening(form:PortForm){return form==='rj45'?{widthM:.016,heightM:.014}:form==='sfp'?{widthM:.015,heightM:.011}:form==='osfp'?{widthM:.025,heightM:.015}:{widthM:.022,heightM:.014};}
/** Original managed-copper front: declared access and dedicated uplink cages plus
 * the schedule's distinct mgmt0 endpoint. Never borrow an access cage for management.
 * This is a generic exterior, not a manufacturer port-location/clearance drawing.
 */
function managedCopperPorts(device:RackDevice,count:number,uplinks:number,uplinkForm:PortForm,uplinkGbps?:number){
 const access={...portOpening('rj45'),widthM:.0145}; // Clears the 12 mm plug and both 1.2 mm cage walls.
 const groups=[{prefix:'P',count,opening:access,form:'rj45' as PortForm,gap:.0008},{prefix:'UP',count:uplinks,opening:portOpening(uplinkForm),form:uplinkForm,gap:.002},{prefix:'mgmt',count:1,opening:portOpening('rj45'),form:'rj45' as PortForm,gap:0}].filter(g=>g.count>0);
 const banks=groups.map(g=>{const rows=Math.min(g.count,2),columns=Math.ceil(g.count/rows);return{...g,rows,columns,width:columns*g.opening.widthM+(columns-1)*g.gap};});
 const width=banks.reduce((sum,b)=>sum+b.width,0)+(banks.length-1)*.003;
 if(width>device.widthM-.004||banks.some(b=>b.rows*b.opening.heightM+(b.rows-1)*.002>device.heightM-.008))return undefined;
 const ports:DeviceFacePort[]=[];let left=-width/2;
 for(const bank of banks){
  for(let i=0;i<bank.count;i++){
   const row=Math.floor(i/bank.columns),column=i%bank.columns;
   ports.push({name:bank.prefix==='mgmt'?'mgmt0':`${bank.prefix}${i+1}`,role:'oob',form:bank.form,x:left+bank.opening.widthM/2+column*(bank.opening.widthM+bank.gap),z:(row-(bank.rows-1)/2)*(bank.opening.heightM+.002)-.002,...bank.opening,basis:'generic',cage:bank.prefix==='P'?`C${i+1}`:bank.prefix==='mgmt'?'mgmt':`UP${i+1}`,logicalLane:0,logicalLanes:1,portGbps:bank.prefix==='UP'?uplinkGbps:1});
  }
  left+=bank.width+.003;
 }
 return ports;
}
/** Original planning profile: separate NIC, host/front-end, storage-network and BMC bands.
 * OCP defines building blocks, not a single enclosure face; these coordinates are explicitly generic.
 */
export function rackDevicePortPanel(item:CatalogItem,device:RackDevice,lookup:(id:string)=>CatalogItem|undefined=()=>undefined){
 const ports:DeviceFacePort[]=[],slot=device.slot,component=slot.catalogId?lookup(slot.catalogId):undefined;
 if(device.kind==='network'&&slot.ports){
  const form=formFor((component?.switch?.portGbps??100)*(component?.switch?.portsPerCage??1),component?.model),cols=['rj45','sfp'].includes(form)?24:16;
  if(slot.fabricKey==='oob'&&form==='rj45'&&slot.ports<=48){
   const count=component?.switch?.uplinkPorts??0,speed=component?.switch?.uplinkPortGbps;
   const validSpeed=speed!==undefined&&Number.isFinite(speed)&&speed>0?speed:undefined;
   const separate=Number.isSafeInteger(count)&&count>=0?managedCopperPorts(device,slot.ports,count,validSpeed!==undefined?formFor(validSpeed):'pluggable',validSpeed):undefined;
   if(separate)return {profile:'switch-bank' as const,ports:separate,bands:[],chassis:'managed-copper/1' as const,chassisCooling:undefined};
  }
  const opening=portOpening(form),rows=Math.max(1,Math.floor((device.heightM-.012)/(opening.heightM+.002))),capacity=cols*rows,lanes=component?.switch?.portsPerCage??Math.max(1,Math.ceil(slot.ports/capacity)),cages=Math.ceil(slot.ports/lanes),hasMgmt=slot.fabricKey!=='oob';
  for(let p=1;p<=slot.ports;p++){const cage=Math.floor((p-1)/lanes),pos=rackPortLayout(device.widthM,device.heightM,[],`P${cage+1}`,cages,cols);
   ports.push({name:`P${p}`,role:(['scale-out','frontend','storage','oob'].includes(slot.fabricKey??'')?slot.fabricKey:'network') as PortRole,form,x:hasMgmt?pos.x*.90-device.widthM*.035:pos.x,z:pos.z-(device.heightM>=.07?.003:.002),...opening,basis:'generic',cage:`C${cage+1}`,logicalLane:(p-1)%lanes,logicalLanes:lanes});
  }
  // The generic switch BMC is distinct from data cages. Dense logical radices share estimated cages; this is not a verified breakout map.
  if(hasMgmt)ports.push({name:'mgmt0',role:'oob',form:'rj45',x:device.widthM*.42,z:0,...portOpening('rj45'),basis:'generic',cage:'mgmt'});
  return {profile:'switch-bank' as const,ports,bands:[],chassis:undefined,chassisCooling:undefined};
 }
 if(!['server','storage'].includes(device.kind))return {profile:'none' as const,ports,bands:[],chassis:undefined,chassisCooling:undefined};
 const node=findNodeSpec(slot.componentRef??String(item.meta?.node??'')),c=component?.compute??item.compute;
 const nodes=Math.max(1,c?.nodesPerRack??(c?.gpusPerNode?Math.round(c.gpus/c.gpusPerNode):1)),layered=device.heightM>=.10;
 const roles=['scale-out','frontend','storage','oob'] as const;
 const bands:{role:PortRole;z:number;label:string}[]=[];
 for(const role of roles){
  const nics=node?.nics.filter(n=>n.role===role),specPorts=nics?.reduce((n,s)=>n+s.count*s.portsPerNic,0);
  const count=Math.min(256,specPorts??Math.max(0,Math.round((role==='scale-out'?(c?.gpus??0)*(c?.scaleOutPortsPerGpu??0):role==='frontend'?c?.frontendPorts??0:role==='storage'?c?.storagePorts??0:c?.oobPorts??nodes)/nodes)));
  if(!count)continue;
  const speed=nics?.[0]?.portGbps??(role==='scale-out'?c?.scaleOutPortGbps:role==='frontend'?c?.frontendPortGbps:role==='storage'?c?.storagePortGbps:1)??100;
  const adapter=nics?.[0]?.catalogId?lookup(nics[0].catalogId):undefined,form=formFor(speed,adapter?.model);
  const z=(layered?({'scale-out':.30,frontend:.04,storage:-.19,oob:-.37}[role]):role==='scale-out'?.19:-.20)*device.heightM;
  const center=layered?(role==='oob'?-device.widthM*.30:0):role==='scale-out'?0:role==='frontend'?-device.widthM*.28:role==='storage'?device.widthM*.09:device.widthM*.36;
  const span=device.widthM*(layered?(role==='scale-out'?.76:role==='oob'?.12:.40):(role==='scale-out'?.76:.18));
  const columns=Math.min(count,Math.max(1,Math.floor(span/(portOpening(form).widthM+.009))));
  bands.push({role,z,label:role==='scale-out'?'RDMA / NIC':role==='frontend'?'HOST / FRONT-END':role==='storage'?'STORAGE NIC':'BMC'});
  for(let i=0;i<count;i++){
   const col=i%columns,rows=Math.ceil(count/columns),row=Math.floor(i/columns),rowCount=Math.min(columns,count-row*columns);
   const x=center+(rowCount===1?0:(col/(rowCount-1)-.5)*span),dz=(row-(rows-1)/2)*.018;
   ports.push({name:role==='oob'&&count===1?'bmc':`${prefix[role]}${i}`,role,form,x,z:z+dz,...portOpening(form),basis:'generic'});
  }
 }
 const frontBezel = node?.meta?.frontBezel === 'dgx-b300' ? 'dgx-b300' as const : undefined;
 const cooling=serverCoolingProfile(component&&(component.cooling||component.accelModule)?component:item),hybrid=applyHybridGpuPorts(device,ports,cooling,frontBezel?'front':'rear');
 const compact=!hybrid&&applyCompactHostPorts(device,ports);
 return {profile:layered?'layered-io' as const:'compact-io' as const,ports,bands,chassis:hybrid?HYBRID_GPU_CHASSIS:compact?COMPACT_HOST_CHASSIS:undefined,chassisCooling:hybrid?cooling:undefined,frontBezel};
}
/** The medium chooses the attachment, independently from the network's color or purpose. */
export function cableJacketProfile(cable:CableType|undefined){
 const kind=cable?.kind,medium=cable?.medium??kind,name=`${cable?.id??''} ${cable?.name??''}`;
 const attachment=kind==='cat6a'?'rj45':kind==='aoc'?'aoc':['dac','aec','acc'].includes(kind??'')?'direct-copper':['mmf','smf'].includes(medium??'')?'optic':'unknown';
 const fibre=attachment!=='optic'?'none':/mpo|sr[48]|dr[48]/i.test(name)?'mpo':/duplex|\blc\b|fr[48]|lr[48]/i.test(name)?'lc':'generic';
 const radiusM=attachment==='rj45'?.003:attachment==='direct-copper'?.0045:.0022;
 return {attachment,fibre,radiusM};
}
export function cableTermination(port:DeviceFacePort,cable:CableType|undefined){
 const {attachment,fibre,radiusM}=cableJacketProfile(cable);
 const form=attachment==='rj45'?'rj45':port.form==='rj45'&&attachment!=='unknown'?'pluggable':port.form;
 const exitM=attachment==='rj45'?.032:form==='sfp'?.048:.064;
 return {form,attachment,fibre,exitM,radiusM,logicalLanes:port.logicalLanes??1,basis:'generic' as const};
}
