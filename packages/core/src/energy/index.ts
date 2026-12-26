import {findCatalogItem} from '../catalog/catalog.ts';
import {resolveCatalog,withCatalog} from '../catalog/registry.ts';
import {evaluateHydraulics,prepareHydraulics} from '../hydraulics/index.ts';
import {IT_LOAD_CATEGORIES} from '../engines/context.ts';
import {analyzeProject} from '../engines/index.ts';
import type {Project,ProjectAnalysis} from '../model/types.ts';
import {facilityThermalRoutes,linkedThermalPlant} from '../facility/connections.ts';
import {allocateEnergyWorkloads,energyGpuPools,type EnergyWorkloadInput} from './workloadAllocation.ts';
import {primaryCircuits} from './primary.ts';
import {CHW_SETPOINT_TOLERANCE_C,dryChwTemperatureLimit,energyConditionAtHour,energySettings} from './settings.ts';
import {chillerPlant,dryCoil} from './plant.ts';
import type {EnergyResult,EnergySettings,EnergySnapshot} from './types.ts';
export * from './types.ts';export * from './settings.ts';export * from './plant.ts';export * from './primary.ts';
export const ENERGY_REFERENCE_IDS=['epanet-hydraulics@2.2','haaland-friction@1983','lbl-buildings-cdu@14.0.0','energyplus-plant@24.2','lbl-energy-validation@2013','doe-dc-metering@2017'] as const;
export {energySuTarget} from './workloadAllocation.ts';
export interface EnergyNetworkInput {
 kwByHall:Record<string,number>;
 supplyLimitKW:number|null;
 workloads?:EnergyWorkloadInput[];
}
export function energyNetworkInput(project:Project,analysis:ProjectAnalysis):EnergyNetworkInput {
 const kwByHall:Record<string,number>={},loads=analysis.network.rackLoads??[],equipment=new Map(project.equipment.map(e=>[e.id,e]));
 const switches=loads.reduce((s,r)=>s+r.kw,0);
 for(const hall of project.halls){const kw=loads.reduce((s,r)=>s+(equipment.get(r.rackId)?.hallId===hall.id?r.kw:0),0);kwByHall[hall.id]=kw+(switches>0?analysis.network.transceiverKW*kw/switches:0);}
 const allocated=project.halls.reduce((s,h)=>s+(h.facilityPowerBudgetKW??0),0);
 const substations=new Map<string,number>();for(const f of project.site.utility)substations.set(f.substation,(substations.get(f.substation)??0)+f.capacityMVA);
 const total=[...substations.values()].reduce((a,b)=>a+b,0),available=substations.size>=2?total-Math.max(...substations.values()):total;
 const utility=available>0?available*.95*1000:0;
 const allAllocated=project.halls.length>0&&project.halls.every(h=>(h.facilityPowerBudgetKW??0)>0);
 const workloads = analysis.workloads.flatMap(result => {
  const job = project.workloads.find(workload => workload.id === result.workloadId);
  if (!job || !result.computeRackCatalogId || !Number.isFinite(result.computePowerKW) || result.gpus <= 0 || result.memoryOverBudget || result.memoryInfeasible) return [];
  return [{id:job.id,gpus:result.gpus,catalogId:result.computeRackCatalogId,computeKW:result.computePowerKW!,durationHours:Math.max(0,job.durationDays*24),clusterId:result.clusterId,fabricId:result.computeFabricId,hallIds:result.computeHallIds}];
 });
 return {kwByHall,supplyLimitKW:allAllocated?Math.min(allocated,utility):utility,workloads};
}
const sum=(values:number[])=>values.reduce((a,b)=>a+b,0),clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n));
/** Curve is a visible interpolation assumption, not a measured utilization-to-power benchmark. */
export function itPowerAtLoad(id:string,loadPct:number,ceiling=1){
 const item=findCatalogItem(id),rated=Math.max(0,item?.power?.nameplateKW??0),idle=clamp(item?.power?.idleKW??rated*.25,0,rated);
 return (idle+(rated-idle)*clamp(loadPct/100,0,1))*clamp(ceiling,0,1);
}
export function prepareEnergy(project:Project,input:Partial<EnergySettings>,network:EnergyNetworkInput){
 const settings=energySettings(project,input);
 const plant=linkedThermalPlant(project);
 const bank=(kind:'fws'|'chw'|'condenser')=>plant.filter(p=>p.connection.kind===kind);
 const dryBank=bank('fws'),chillerBank=bank('chw'),towerBank=bank('condenser');
 const plantBanks={dryBank,chillerBank,towerBank};
 const routes=facilityThermalRoutes(project,plant);
 const circuits=project.halls.flatMap(h=>(['fws','chw'] as const).flatMap(kind=>{
  const route=routes.find(r=>r.hallId===h.id&&r.kind===kind);
  const disconnectedAssetId=route?undefined:project.facilityThermalBindings?.[h.id]?.[kind];
  const circuitSettings=route?{...settings,primaryLengthM:route.roundTripM}:disconnectedAssetId?{...settings,primaryPumpSpeedPct:0}:settings;
  return primaryCircuits(project,h.id,kind,circuitSettings).map(circuit=>({...circuit,siteRoute:route,disconnectedAssetId}));
 }));
 const hydraulics=project.halls.map(h=>prepareHydraulics(project,h.id));
 const primaryFlows=new Map(circuits.filter(c=>c.kind==='fws').flatMap(c=>c.branches.map(b=>[b.equipmentId,b.flowLpm] as const)));
 const crahs=project.equipment.flatMap(e=>{const item=findCatalogItem(e.catalogId);return item&&['crah','fan-wall'].includes(item.category)?[{e,item}]:[];});
 const chiller=findCatalogItem(project.cooling.chillerCatalogId),dry=findCatalogItem('drycooler-2000');
 const equipment=new Map(project.equipment.map(e=>[e.id,e]));
 const airTransferLimitKW=sum(circuits.filter(c=>c.kind==='chw').flatMap(c=>c.branches.map(b=>{
  const item=findCatalogItem(equipment.get(b.equipmentId)!.catalogId)!;
  return Math.min(item.capacity?.coolingKW??0,b.flowLpm*.997*4.18/60*6);
 })));
 return {project,settings,network,circuits,hydraulics,primaryFlows,crahs,chiller,dry,plantBanks,airTransferLimitKW,gpuPools:energyGpuPools(project,itPowerAtLoad)};
}
export type PreparedEnergy=ReturnType<typeof prepareEnergy>;

export function energySnapshot(prepared:PreparedEnergy,hour:number,detail=false){
 const {project,settings:s,network,circuits,primaryFlows}=prepared;
 const point=energyConditionAtHour(s,hour),loadPct=point.loadPct,outdoorC=point.outdoorC;
 const workload=s.loadSource==='workloads'?allocateEnergyWorkloads(prepared.gpuPools.pools,network.workloads??[],s,hour):null;
 let rackKW=0,liquidITKW=0;
 const transient:Project={...project,cooling:{...project.cooling},equipment:project.equipment.map(e=>{
  const item=findCatalogItem(e.catalogId);if(!item||!IT_LOAD_CATEGORIES.has(item.category))return e;
  const pool=prepared.gpuPools.poolByEquipment.get(e.id);
  const kw=itPowerAtLoad(item.id,workload&&pool?workload.pct.get(pool)??0:loadPct,e.loadFactor??1);rackKW+=kw;liquidITKW+=kw*(item.cooling?.liquidFraction??0);
  return {...e,loadFactor:item.power?.nameplateKW?kw/item.power.nameplateKW:0};
 })};
 const networkKW=sum(Object.values(network.kwByHall)),itKW=rackKW+networkKW,airITKW=itKW-liquidITKW;
 let hydraulics=prepared.hydraulics.map(h=>evaluateHydraulics(transient,h,primaryFlows,{includePipes:false}));
 const tcsPumpKW=sum(hydraulics.map(h=>h.estimatedPumpKW)),tcsHydraulicKW=sum(hydraulics.flatMap(h=>h.pumps.map(p=>p.hydraulicKW)));
 const liquidRequested=liquidITKW+tcsHydraulicKW;
 const tcsUnremoved=clamp(sum(hydraulics.map(h=>h.heatKW-sum(h.loops.map(l=>l.heatKW-l.uncooledHeatKW)))),0,liquidRequested);
 const primaryPumpKW=sum(circuits.map(c=>c.pumpKW)),primaryHydraulicKW=sum(circuits.map(c=>c.flowLpm*c.dpKPa/60000));
 const fws=circuits.filter(c=>c.kind==='fws'),chw=circuits.filter(c=>c.kind==='chw');
 const fwsFlowLpm=sum(fws.map(c=>c.flowLpm)),chwFlowLpm=sum(chw.map(c=>c.flowLpm));
 const fwsCapacity=fwsFlowLpm*.997*4.18/60,chwCapacity=chwFlowLpm*.997*4.18/60;
 const fwsHydraulic=sum(fws.map(c=>c.flowLpm*c.dpKPa/60000)),chwHydraulic=sum(chw.map(c=>c.flowLpm*c.dpKPa/60000));
 const liquidCollected=Math.max(0,liquidRequested-tcsUnremoved),liquidPlantLoad=liquidCollected+fwsHydraulic;
 const {dryBank,chillerBank,towerBank}=prepared.plantBanks;
 const activeDry=dryBank.slice(0,Math.max(0,dryBank.length-(s.dryCoolerOutageUnits??0)));
 const activeChillers=chillerBank.slice(0,Math.max(0,chillerBank.length-(s.chillerOutageUnits??0)));
 const dryCount=dryBank.length?activeDry.length:Math.max(0,s.dryCoolerUnits-(s.dryCoolerOutageUnits??0));
 const chillerCount=chillerBank.length?activeChillers.length:Math.max(0,s.chillerUnits-(s.chillerOutageUnits??0));
 const dryUnitKW=activeDry.length?sum(activeDry.map(p=>p.item.capacity!.coolingKW!))/dryCount:(prepared.dry?.capacity?.coolingKW??2000);
 const dryUnitFanKW=activeDry.length?sum(activeDry.map(p=>p.item.power?.nameplateKW??0))/dryCount:(prepared.dry?.power?.nameplateKW??45);
 const capacityChiller=activeChillers.length?sum(activeChillers.map(p=>p.item.capacity!.coolingKW!))/chillerCount:(prepared.chiller?.capacity?.coolingKW??1500);
 const towerCapacity=towerBank.length?sum(towerBank.map(p=>p.item.capacity!.coolingKW!)):Infinity;
 const chillerUnitKW=Math.min(capacityChiller,towerCapacity/(1+1/s.chillerCop)/Math.max(1,chillerCount));
 const mode=project.cooling.heatRejection,waterCooled=mode==='water-cooled-chiller';
 const isDry=mode==='hybrid'||mode==='dry-cooler';
 // In all-dry mode the installed dry bank is partitioned between independent warm and chilled loops.
 const warmShare=mode==='dry-cooler'?(itKW>0?liquidITKW/itKW:0):1;
 const warmUnits=isDry?dryCount*warmShare:0,coldUnits=mode==='dry-cooler'?dryCount-warmUnits:0;
 const warmDry=dryCoil(liquidPlantLoad,fwsCapacity,project.cooling.fwsSupplyC,outdoorC,warmUnits,dryUnitKW,dryUnitFanKW,s);
 const fwsSupplyC=isDry&&liquidPlantLoad>0?warmDry.supplyC:project.cooling.fwsSupplyC;
 let upsLossKW=0,distributionLossKW=0,transformerLossKW=0,electricalRoomCoolingKW=0,crahFanKW=0,dryFanKW=0,chillerKW=0,airCollected=0,airRequired=0,dryRemovedKW=0,chillerRemovedKW=0,dryCapacityKW=0,chillerCapacityKW=0,liquidPlantRemoved=0,airPlantRemoved=0;
 let chillerLoad=0;
 let electricalIterationResidual=Infinity;
 // Where the losses are made decides what cools them, as the design has it (engines/power.ts): the IT hall's air takes the IT air heat, the
 // CDU pumps' motor losses, the distribution losses (busways, tap-offs) and the auxiliary load, and its CRAHs take that out. The
 // UPS and the transformers sit in the electrical rooms and at the substation: their heat is the rooms', taken out by the rooms'
 // cooling at electricalRoomCop, and goes outdoors with the power of that cooling — not through the hall's CRAHs. (Counted in the
 // hall's air, they overloaded them at full load: on the GB300 reference, 697 kW more than its CRAHs take, so no PUE.)
 for(let iteration=0;iteration<60;iteration++){
  const indoor=airITKW+Math.max(0,tcsPumpKW-tcsHydraulicKW)+distributionLossKW+s.auxiliaryKW;
  const crahCapacity=sum(prepared.crahs.map(({item})=>item.capacity?.coolingKW??0));
  const ratio=crahCapacity>0?clamp(indoor/crahCapacity,s.minFanPct/100,1):0;
  crahFanKW=indoor>0?sum(prepared.crahs.map(({item})=>item.power?.nameplateKW??0))*ratio**3:0;
  airRequired=indoor+crahFanKW;
  airCollected=Math.min(airRequired,prepared.airTransferLimitKW);
  const airPlantLoad=airCollected+chwHydraulic;
  const coldDry=dryCoil(airPlantLoad,chwCapacity,s.chwSupplyC,outdoorC,coldUnits,dryUnitKW,dryUnitFanKW,s);
  // No bounded chilled-water operating point is claimed above the cold-loop setpoint.
  const coldAtSetpoint=coldDry.supplyC<=s.chwSupplyC+CHW_SETPOINT_TOLERANCE_C?coldDry.removedKW:0;
  chillerLoad=(isDry?0:liquidPlantLoad)+(mode==='dry-cooler'?0:airPlantLoad);
  const chiller=chillerPlant(chillerLoad,outdoorC,chillerCount,chillerUnitKW,waterCooled,s);
  const liquidShare=chillerLoad>0?(isDry?0:liquidPlantLoad)/chillerLoad:0;
  liquidPlantRemoved=isDry?warmDry.removedKW:chiller.removedKW*liquidShare;
  airPlantRemoved=mode==='dry-cooler'?coldAtSetpoint:chiller.removedKW*(1-liquidShare);
  chillerKW=chiller.powerKW;dryFanKW=isDry?warmDry.fanKW+(mode==='dry-cooler'?coldDry.fanKW:0):0;
  dryRemovedKW=isDry?warmDry.removedKW+(mode==='dry-cooler'?coldAtSetpoint:0):0;
  chillerRemovedKW=chiller.removedKW;dryCapacityKW=warmDry.capacityKW+(mode==='dry-cooler'?coldDry.capacityKW:0);chillerCapacityKW=chiller.capacityKW;
  electricalRoomCoolingKW=(upsLossKW+transformerLossKW)/s.electricalRoomCop;
  const critical=itKW+(project.power.mechanicalOnUps?tcsPumpKW+crahFanKW:0);
  const nextUps=critical*(1/s.upsEfficiency-1),nextDistribution=critical*s.distributionLossPct/100;
  const downstream=itKW+tcsPumpKW+primaryPumpKW+crahFanKW+dryFanKW+chillerKW+electricalRoomCoolingKW+nextUps+nextDistribution+s.auxiliaryKW;
  const nextTransformer=downstream*(1/(1-s.transformerLossPct/100)-1);
  electricalIterationResidual=Math.max(Math.abs(nextUps-upsLossKW),Math.abs(nextDistribution-distributionLossKW),Math.abs(nextTransformer-transformerLossKW));
  if(electricalIterationResidual<1e-7)break;
  upsLossKW=nextUps;distributionLossKW=nextDistribution;transformerLossKW=nextTransformer;
 }
 const liquidPlantUnremoved=Math.max(0,liquidPlantLoad-liquidPlantRemoved),airPlantUnremoved=Math.max(0,airCollected+chwHydraulic-airPlantRemoved);
 const unremovedKW=tcsUnremoved+Math.max(0,airRequired-airCollected)+liquidPlantUnremoved+airPlantUnremoved;
 transient.cooling={...transient.cooling,fwsSupplyC,fwsReturnC:fwsSupplyC+Math.max(0,project.cooling.fwsReturnC-project.cooling.fwsSupplyC)};
 if(detail||Math.abs(fwsSupplyC-project.cooling.fwsSupplyC)>=1e-9){
  hydraulics=prepared.hydraulics.map(h=>evaluateHydraulics(transient,h,primaryFlows,{includePipes:detail}));
 }
 if(liquidPlantUnremoved>1e-4)for(const h of hydraulics){for(const r of h.racks){r.supplyC=null;r.returnC=null;if(r.status==='ok')r.status='thermal-limit';}for(const l of h.loops){l.supplyC=null;l.returnC=null;l.thermalStatus='over-capacity';}for(const p of h.pipes){p.temperatureC=null;for(const segment of p.segments)segment.temperatureC=null;}}
 const tcsSupply=hydraulics.flatMap(h=>h.racks.flatMap(r=>r.supplyC===null?[]:[r.supplyC])),tcsReturn=hydraulics.flatMap(h=>h.racks.flatMap(r=>r.returnC===null?[]:[r.returnC]));
 const eqById=new Map(project.equipment.map(e=>[e.id,e]));
 const overTempRacks=sum(hydraulics.map(h=>h.racks.filter(r=>{const item=findCatalogItem(eqById.get(r.equipmentId)!.catalogId)!;return r.supplyC!==null&&r.supplyC>(item.cooling?.maxCoolantSupplyC??65)||r.returnC!==null&&r.returnC>(item.liquidInterface?.maxFluidC??65);}).length));
 const coolingKW=tcsPumpKW+primaryPumpKW+crahFanKW+dryFanKW+chillerKW+electricalRoomCoolingKW;
 const facilityKW=itKW+coolingKW+upsLossKW+distributionLossKW+transformerLossKW+s.auxiliaryKW;
 const directHeatKW=dryFanKW+Math.max(0,primaryPumpKW-primaryHydraulicKW)+upsLossKW+transformerLossKW+electricalRoomCoolingKW,plantHeatKW=dryRemovedKW+chillerRemovedKW+chillerKW,externalHeatKW=directHeatKW+plantHeatKW;
 const warnings:string[]=[];
 if(circuits.some(c=>c.disconnectedAssetId))warnings.push('disconnected-plant');
 if(mode==='dry-cooler'&&airRequired>1e-4&&dryChwTemperatureLimit(outdoorC,s))warnings.push('dry-chw-approach');
 if(chillerCount===0&&chillerLoad>1e-4)warnings.push('no-active-chiller');
 if(unremovedKW>1e-4)warnings.push('unremoved');if(overTempRacks)warnings.push('temperature');
 if(fwsSupplyC>project.cooling.fwsSupplyC+.1)warnings.push('warm-fws');
 if(hydraulics.some(h=>h.racks.some(r=>r.status==='low-flow')))warnings.push('low-flow');
 if(hydraulics.some(h=>!h.converged)||circuits.some(c=>!c.solution.converged))warnings.push('hydraulic-convergence');
 if(electricalIterationResidual>=1e-7)warnings.push('electrical-convergence');
 if(mode==='water-cooled-chiller')warnings.push('tower-boundary');
 if(workload&&workload.summary.unservedKW>1e-5)warnings.push('workload-power-cap');
 const hydraulicConverged=hydraulics.every(h=>h.converged)&&circuits.every(c=>c.solution.converged);
 const overBudgetKW=network.supplyLimitKW===null?0:Math.max(0,facilityKW-network.supplyLimitKW);if(overBudgetKW>1e-5)warnings.push('supply-limit');
 const sample:EnergySnapshot={hour,loadPct,outdoorC,itKW,networkKW,liquidITKW,airITKW,tcsPumpKW,tcsHydraulicKW,primaryPumpKW,primaryHydraulicKW,crahFanKW,dryFanKW,chillerKW,electricalRoomCoolingKW,upsLossKW,distributionLossKW,transformerLossKW,auxiliaryKW:s.auxiliaryKW,facilityKW,
  pue:itKW>0&&unremovedKW<1e-4&&overTempRacks===0&&hydraulicConverged&&electricalIterationResidual<1e-7?facilityKW/itKW:null,fwsSupplyC:fwsCapacity>1e-9&&liquidPlantUnremoved<=1e-4?fwsSupplyC:null,fwsReturnC:fwsCapacity>1e-9&&liquidPlantUnremoved<=1e-4?fwsSupplyC+liquidPlantLoad/fwsCapacity:null,tcsSupplyMaxC:tcsSupply.length?Math.max(...tcsSupply):null,tcsReturnMaxC:tcsReturn.length?Math.max(...tcsReturn):null,
  liquidCoolingDemandKW:liquidPlantLoad,airCoolingDemandKW:airCollected+chwHydraulic,liquidCollectedKW:liquidCollected,airCollectedKW:airCollected,
  fwsFlowLpm,chwFlowLpm,dryRemovedKW,chillerRemovedKW,dryCapacityKW,chillerCapacityKW,unremovedKW,externalHeatKW,directHeatKW,plantHeatKW,heatResidualKW:facilityKW-externalHeatKW-unremovedKW,
  gridLimitKW:network.supplyLimitKW,overBudgetKW,electricalResidualKW:facilityKW-(itKW+coolingKW+upsLossKW+distributionLossKW+transformerLossKW+s.auxiliaryKW),lowFlowRacks:sum(hydraulics.map(h=>h.racks.filter(r=>r.status==='low-flow').length)),isolatedRacks:sum(hydraulics.map(h=>h.racks.filter(r=>r.status==='isolated').length)),overTempRacks,hydraulicConverged,...(workload?{workloadInput:workload.summary}:{}),warnings};
 return {sample,hydraulics};
}
export function runEnergy(prepared:PreparedEnergy,onProgress?:(completed:number,total:number)=>void):EnergyResult {
 const samples:EnergySnapshot[]=[];
 for(let hour=0;hour<prepared.settings.durationHours;hour++){samples.push(energySnapshot(prepared,hour).sample);onProgress?.(hour+1,prepared.settings.durationHours);}
 const total=(fn:(s:EnergySnapshot)=>number)=>sum(samples.map(fn));
 const facilityKWh=total(s=>s.facilityKW),itKWh=total(s=>s.itKW);
 const thermalIssueHours=samples.filter(s=>s.unremovedKW>1e-4||s.overTempRacks>0).length;
 return {model:'aidc-energy-thermal/1',sourceProjectId:prepared.project.id,settings:prepared.settings,linkedPlant:[...prepared.plantBanks.dryBank,...prepared.plantBanks.chillerBank,...prepared.plantBanks.towerBank].map(p=>({assetId:p.connection.assetId,catalogId:p.item.id,circuit:p.connection.kind,capacityKW:p.item.capacity!.coolingKW!})),references:[...ENERGY_REFERENCE_IDS],assumptions:[...(prepared.settings.loadSource==='workloads'?['workload-mean-compute-kw','shared-per-server-model-rack-load']:[]),'catalog-idle-linear-load','fixed-network-power','fixed-speed-pumps','equivalent-facility-pipe-network','estimated-pump-and-hx-curves','inferred-dry-coil-UA','estimated-chiller-COP-and-derating','quasi-steady-hourly-no-thermal-storage','distribution-and-auxiliary-heat-to-indoor-air','ups-and-transformer-heat-to-electrical-rooms','pump-motor-losses-outdoor','not-live-telemetry','not-vendor-or-field-validated'],samples,circuits:prepared.circuits,selected:{index:0,hydraulics:energySnapshot(prepared,0,true).hydraulics},
  summary:{facilityKWh,itKWh,coolingKWh:total(s=>s.tcsPumpKW+s.primaryPumpKW+s.crahFanKW+s.dryFanKW+s.chillerKW+s.electricalRoomCoolingKW),lossKWh:total(s=>s.upsLossKW+s.distributionLossKW+s.transformerLossKW),auxiliaryKWh:total(s=>s.auxiliaryKW),externalHeatKWh:total(s=>s.externalHeatKW),unremovedKWh:total(s=>s.unremovedKW),peakKW:Math.max(...samples.map(s=>s.facilityKW)),pue:itKWh>0&&samples.every(s=>s.pue!==null)?facilityKWh/itKWh:null,maxElectricalResidualKW:Math.max(...samples.map(s=>Math.abs(s.electricalResidualKW))),maxHeatResidualKW:Math.max(...samples.map(s=>Math.abs(s.heatResidualKW))),overBudgetHours:samples.filter(s=>s.overBudgetKW>1e-5).length,thermalIssueHours}};
}
export function analyzeEnergy(project:Project,input:Partial<EnergySettings>=project.power.energyStudy??{}):EnergyResult {
 return withCatalog(resolveCatalog(project),()=>runEnergy(prepareEnergy(project,input,energyNetworkInput(project,analyzeProject(project)))));
}
export function energyCsv(result:EnergyResult){
 const keys=Object.keys(result.samples[0]).filter(k=>k!=='warnings'&&k!=='workloadInput') as Exclude<keyof EnergySnapshot,'warnings'|'workloadInput'>[];
 const columns=['provenance','model',...keys,'activeWorkloads','workloadComputeKW','unservedWorkloadKW','warnings'];
 return [columns.join(','),...result.samples.map(s=>[
  'simulated',result.model,...keys.map(k=>s[k]??''),s.workloadInput?.activeIds.length??'',s.workloadInput?.computeKW??'',s.workloadInput?.unservedKW??'',s.warnings.join('|'),
 ].join(','))].join('\n');
}
