import { createReferenceProject } from '../reference.ts';
import { applyHallLayout, calibrateLayout, growHallToFit, interHallCoreFor } from '../fit.ts';
import { findLayoutTemplate, standardCorridors } from '../templates/index.ts';
import { standardsPreset } from '../../standards/registry.ts';
import { findModelPreset, presetModelFields } from '../../workload/presets.ts';
import { analyzeProject } from '../../engines/index.ts';
import { buildGeneratedCableSchedule, buildSwitchUnits } from '../../engines/links.ts';
import { cableEditFromRow, resolveCablePlan } from '../../engines/cabling.ts';
import { exportSpaceBundle } from '../../facility/spaces.ts';
import { saveFacilityPlacement } from '../../facility/placements.ts';
import { addFacilityEquipment } from '../../facility/equipment.ts';
import { operationsInventory } from '../../operations/assets.ts';
import type { Hall, Project } from '../../model/types.ts';
import type { HallLayoutOptions } from '../generate.ts';
import type { OperationsScenario } from '../../operations/simulation.ts';
export const SHOWCASE_NAME='MI355X cluster';
/** Fictional campus. Public model / hardware facts are distinct from editable planning assumptions. All geometry is original. */
export function createShowcaseProject(options:{nodesPerRack?:4|8}={}):Project {
 const dense=options.nodesPerRack!==4,nodes=dense?8:4,gpus=140*nodes*8,rackCatalogId=dense?'amd-mi355x-dlc-8x':'amd-mi355x-dlc-4x';
 const p=createReferenceProject({pods:1,calibrate:false}).project;
 p.id='showcase-mirae-kimi-k3';p.name=SHOWCASE_NAME;p.client='Fictional showcase';
 p.description=`Fictional inference campus: 140 MI355X DLC racks, ${gpus.toLocaleString('en-US')} GPUs; 100 racks in the prefill hall and 40 in the decode hall. Kimi K3 P/D serving, support spaces and repeatable operating scenarios. Planning estimates, not a deployment benchmark.`;
 p.standards=standardsPreset('eia-liquid-uqd');p.site.name='MI355X cluster';p.site.location='Fictional site · KR';
 p.site.utility=p.site.utility.map(f=>({...f,capacityMVA:25}));
 const tpl=findLayoutTemplate('std-eia-liquid-uqd-du')!,corridors=standardCorridors(p.standards.facilityPrecheck);
 const base=structuredClone(p.halls[0]);
 const hall=(id:string,name:string):Hall=>({...structuredClone(base),id,name,width:0,depth:0,origin:{x:0,y:0},keepouts:[],itPowerBudgetKW:8000*(dense?2:1),liquidCoolingBudgetKW:7000*(dense?2:1),airCoolingBudgetKW:2500*(dense?2:1)});
 p.halls=[hall('hall-prefill','Hall P — Prefill · 100 racks'),hall('hall-decode','Hall D — Decode · 40 racks')];
 p.equipment=[];p.containments=[];p.trays=[];p.busways=[];p.schedule.waves=[];
 delete p.reservations;delete p.servicesZones;delete p.clusters;
 p.growth='single-build';p.network.scaleOut={...p.network.scaleOut,fabric:'roce-generic-400',topology:'rail-optimized',switchCatalogId:'generic-roce-400',spinePlacement:'central-end'};
 p.cooling={...p.cooling,cduCatalogId:tpl.pod.cduCatalogId,crahCatalogId:'crah-generic-400',tcsSupplyC:35,tcsDeltaTK:10};
 p.clusters=[{id:'cluster-kimi-pd',name:'Kimi K3 P/D campus fabric',hallIds:p.halls.map(h=>h.id),interHallCore:{zoneHallId:p.halls[0].id}}];
 const plans:HallLayoutOptions[]=[];
 for(const [i,h] of p.halls.entries()) {
  const opts:HallLayoutOptions={hall:h,pods:i===0?5:2,columns:1,joinedCluster:true,templateId:tpl.id,template:{...tpl.pod,gpuRackCatalogId:rackCatalogId,racksPerRow:10,scaleOutSwitchCatalogId:'generic-roce-400'},services:{spineRacks:'auto',storageRacks:4,cpuRacks:2,mgmtRacks:1},crahCatalogId:p.cooling.crahCatalogId,crahs:'auto',crahRedundancy:'N+1',marginM:1,podsPerWave:4,spinePlacement:'central-end',corridors,fabrics:{frontend:{enabled:true,switchCatalogId:p.network.frontend.switchCatalogId,oversubscription:2},storage:{enabled:true,switchCatalogId:p.network.storage.switchCatalogId,oversubscription:1},oob:{enabled:true,switchCatalogId:p.network.oob.switchCatalogId}}};
  const layout=growHallToFit(h,opts);applyHallLayout(p,h.id,layout,opts,{waveStart:1});
  const calibrated=calibrateLayout(p,h,opts,{keepPods:true,quick:true,isolate:true,rounds:2});
  applyHallLayout(p,h.id,calibrated.layout,calibrated.opts,{waveStart:1});
  plans.push(calibrated.opts);
  h.keepouts=[{id:`${h.id}-door`,kind:'door',rect:{x:0,y:h.depth/2-1.2,w:.3,d:2.4},label:'Equipment access'},{id:`${h.id}-egress`,kind:'egress',rect:{x:h.width-.3,y:1,w:.3,d:1.2},label:'Exit'}];
 }
 const [prefill,decode]=p.halls;
 const corePlan=interHallCoreFor(p,prefill.id),coreOpts={...plans[0],interHallCoreRacks:corePlan.racks};
 const coreLayout=growHallToFit(prefill,coreOpts);applyHallLayout(p,prefill.id,coreLayout,coreOpts,{waveStart:1});
 decode.origin={x:prefill.width+20,y:0};
 p.clusters=[{id:'cluster-kimi-pd',name:'Kimi K3 P/D campus fabric',hallIds:p.halls.map(h=>h.id),interHallCore:{zoneHallId:prefill.id}}];
 const model=findModelPreset('kimi-k3')!;
 p.workloads=[{id:'wl-kimi-k3-pd',name:'Kimi K3 · P/D serving',kind:'llm-inference',presetId:model.id,gpuShare:1,model:{...presetModelFields(model),seqLen:65536},durationDays:30,
  inference:{requestsPerSec:70,inputTokens:32768,outputTokens:2048,ttftSloMs:15000,tpotSloMs:50,disaggregated:true,weightPrecision:'fp4',kvPrecision:'fp8',parallelism:{tp:8,pp:1,ep:8,cp:1,expertMapping:'shared'},prefillParallelism:{tp:8,pp:1,ep:8,cp:1,dp:100*nodes,expertMapping:'shared'},decodeParallelism:{tp:8,pp:1,ep:8,cp:1,dp:40*nodes,expertMapping:'shared'}}}];
 p.facilitySpaces=exportSpaceBundle(p).spaces;
 const width=decode.origin.x+decode.width,depth=Math.max(prefill.depth,decode.depth),support=(id:string,name:string,kind:NonNullable<Project['facilitySpaces']>[number]['kind'],x:number,y:number,w:number,d:number)=>({id,name,kind,building:'Building 1',level:'L1',origin:{x,y},width:w,depth:d,clearHeight:4});
 p.facilitySpaces=p.facilitySpaces.map(s=>({...s,building:'Building 1'}));
 p.facilitySpaces.push(support('mmr','Network meet-me room','network-room',prefill.width+4,0,12,10),support('electrical-a','Electrical A','electrical',0,depth+6,18,12),support('battery','Battery energy storage','battery',22,depth+6,12,12),support('electrical-b','Electrical B','electrical',38,depth+6,18,12),support('mechanical','Cooling plant','mechanical',60,depth+6,Math.max(16,width-60),12),support('cooling-yard','Heat rejection yard','cooling-yard',0,-22,width,16));
 const a=analyzeProject(p),rows=buildGeneratedCableSchedule(p,a),plan=resolveCablePlan(p,rows,buildSwitchUnits(p,a));
 const inventory=operationsInventory(p,a);
 const place=(ref:string,spaceId:string,x:number,y:number,width:number,depth:number,height=2.4)=>saveFacilityPlacement(p,inventory,{id:`place-${ref}`,assetId:`power:${ref}`,spaceId,position:{x,y},width,depth,height,rotation:0,notes:'Manual showcase planning envelope for an aggregate design group. Dimensions and service clearances require project-specific review; no capacity is added.'});
 place('xfmr-A','electrical-a',1,1,8,3.2,3);place('ups-1','electrical-a',1,6,6.4,1.5);place('swgr-A','electrical-a',10,6,6,1.4);
 place('xfmr-B','electrical-b',1,1,8,3.2,3);place('ups-2','electrical-b',1,6,6.4,1.5);place('swgr-B','electrical-b',10,6,6,1.4);place('ups-C','electrical-b',9,9,6.4,1.5);
 place('batt-1','battery',1,1,3,2);place('batt-2','battery',6,1,3,2);place('batt-C','battery',1,6,3,2);
 place('gen','cooling-yard',1,3,22,8,3.5);place('mech','cooling-yard',29,3,22,8,3.2);
 addFacilityEquipment(p,inventory,{catalogId:'network-rack-48u',quantity:4,columns:4,gap:.8,rotation:0,spaceId:'mmr',seed:'showcase-mmr',position:{x:1,y:2}});
 addFacilityEquipment(p,inventory,{catalogId:'cdu-facility-2mw',quantity:3,columns:3,gap:1,rotation:0,spaceId:'mechanical',seed:'showcase-plant',position:{x:1,y:2}});
 p.monitoringRules=[{assetId:'power:ups-1',metric:'temperatureC',max:40,staleAfterMin:15},{assetId:'power:batt-1',metric:'socPct',min:20,max:95,staleAfterMin:15},{assetId:'power:mech',metric:'temperatureC',max:38,staleAfterMin:15}];
 const first=plan.rows.find(r=>r.lengthM+2<30&&r.fabricKey==='scale-out');
 if(first){const pin=cableEditFromRow(first,'showcase-service-loop');pin.lengthM+=2;pin.notes='Showcase: additional service-loop allowance reviewed manually.';p.network.cableEdits=[pin];}
 const it=Math.round(a.power.itDesignKW),overhead=Math.round(Math.max(0,a.power.facilityKW-a.power.itDesignKW));
 const scenario:OperationsScenario={name:'Grid reduction + cooling maintenance',durationMin:240,requestedITKW:it,overheadKW:overhead,gridLimitKW:Math.ceil((it+overhead)*1.15),coolingLimitKW:Math.ceil(it*1.1),battery:{capacityKWh:6000,maxChargeKW:2000,maxDischargeKW:2500,initialSoc:.8,reserveSoc:.2,efficiency:.95},events:[{id:'grid-reduction',kind:'grid-limit',startMin:60,endMin:150,valueKW:Math.round((it+overhead)*.75)},{id:'cooling-maintenance',kind:'cooling-limit',startMin:180,endMin:210,valueKW:Math.round(it*.8)}]};
 p.operationsScenarios=[{id:'showcase-flex',...scenario},{...scenario,id:'showcase-without-storage',name:'Same events · no battery',battery:{...scenario.battery,capacityKWh:0}}];
 p.notes=[{id:'showcase-basis',section:'overview',title:'Fictional campus · facts and assumptions',body:`140 racks × ${nodes} nodes × 8 MI355X = ${gpus.toLocaleString('en-US')} GPUs. Hall P: 100 racks / ${100*nodes*8} GPUs / ${100*nodes} eight-GPU prefill replicas. Hall D: 40 racks / ${40*nodes*8} GPUs / ${40*nodes} eight-GPU decode replicas. This is a planning split, not a measured optimum. Replica DP is explicit; hall labels describe physical allocation. The traffic model uses the campus fabric, not a rack-level scheduler.\n\nKimi K3 architecture: Moonshot official model card and config, 2.8T total / 104B active, 93 layers, 24 token-growing MLA layers. Existing runtime model excludes KDA recurrent state and approximates FP4 storage; provision deployment-specific memory overhead before using a real system. Public sources: https://huggingface.co/moonshotai/Kimi-K3 and https://huggingface.co/moonshotai/Kimi-K3/raw/main/config.json (checked 2026-11-03).\n\nMI355X: 288 GB HBM and 8 TB/s from AMD public specifications. ${nodes} nodes per rack (4U DLC chassis class), rack power, cooling capacity, room sizes, costs, 70 req/s, 32K input / 2K output and SLOs are editable showcase assumptions. No matching Kimi K3 on MI355X benchmark is applied. https://www.amd.com/en/products/accelerators/instinct/mi350/mi355x.html\n\nTwelve manually sized planning envelopes map existing aggregate power-design assets to support spaces. They do not add capacity, move hall equipment or establish manufacturer service clearances. Four MMR network racks and three plant CDUs are separate catalog planning items; they add no engineering capacity or cost. The UPS battery envelopes are separate from the scenario BESS. The main hall 3D view retains the original equipment layout. The 6 MWh battery is a scenario assumption, separate from UPS runtime. All visualization geometry uses AIDC original / procedural assets.`}];
 return p;
}
