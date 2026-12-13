/** Aggregate planning model. No device control, packet emulation, CFD or unmeasured throughput prediction. */
export const OPERATIONS_SOLVER_VERSION='aidc-capacity/1';
export interface CapacityEvent { id:string; kind:'grid-limit'|'cooling-limit'|'it-demand'; startMin:number; endMin:number; valueKW:number }
export interface BatterySpec { capacityKWh:number; maxChargeKW:number; maxDischargeKW:number; initialSoc:number; reserveSoc:number; efficiency:number }
export interface OperationsScenario {
  name:string; durationMin:number; requestedITKW:number; overheadKW:number; gridLimitKW:number; coolingLimitKW:number;
  battery:BatterySpec; events:CapacityEvent[];
}
export interface OperationsSample {
  minute:number; requestedITKW:number; admittedITKW:number; curtailedITKW:number; facilityDemandKW:number; facilityServedKW:number;
  unservedFacilityKW:number; gridKW:number; gridLimitKW:number; coolingLimitKW:number; batteryKW:number; energyKWh:number; soc:number;
}
export interface OperationsResult {
  solverVersion:typeof OPERATIONS_SOLVER_VERSION; provenance:'simulated'; scenario:OperationsScenario; samples:OperationsSample[];
  summary:{ requestedITKWh:number; admittedITKWh:number; curtailedITKWh:number; unservedFacilityKWh:number; gridKWh:number; peakGridKW:number; constrainedMinutes:number; finalSoc:number };
}
const nonnegative=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1e9;
/** Strict bounded input keeps an entire run reproducible and prevents partial / non-finite results. */
export function validateOperationsScenario(value:unknown):OperationsScenario {
  const s=value as OperationsScenario,b=s?.battery;
  if(!s||typeof s.name!=='string'||!s.name.trim()||s.name.length>160||!Number.isInteger(s.durationMin)||s.durationMin<1||s.durationMin>1440||![s.requestedITKW,s.overheadKW,s.gridLimitKW,s.coolingLimitKW].every(nonnegative)||!b||![b.capacityKWh,b.maxChargeKW,b.maxDischargeKW].every(nonnegative)||![b.initialSoc,b.reserveSoc].every(v=>Number.isFinite(v)&&v>=0&&v<=1)||b.initialSoc<b.reserveSoc||!Number.isFinite(b.efficiency)||b.efficiency<=0||b.efficiency>1||!Array.isArray(s.events)||s.events.length>100)throw new Error('operations-scenario');
  const ids=new Set<string>();
  for(const e of s.events)if(!e||typeof e.id!=='string'||!e.id||ids.has(e.id)||!['grid-limit','cooling-limit','it-demand'].includes(e.kind)||!Number.isInteger(e.startMin)||!Number.isInteger(e.endMin)||e.startMin<0||e.endMin<=e.startMin||e.endMin>s.durationMin||!nonnegative(e.valueKW))throw new Error('operations-event');else ids.add(e.id);
  // Competing demand traces have no implied ordering; reject them rather than silently picking the last record.
  const demands=s.events.filter(e=>e.kind==='it-demand');
  if(demands.some((e,i)=>demands.some((f,j)=>j<i&&e.startMin<f.endMin&&f.startMin<e.endMin)))throw new Error('operations-demand-overlap');
  return structuredClone(s);
}
export function simulateOperations(input:OperationsScenario):OperationsResult {
  const s=validateOperationsScenario(input),b=s.battery,dt=1/60,minEnergy=b.capacityKWh*b.reserveSoc;
  let energy=b.capacityKWh*b.initialSoc;
  const samples:OperationsSample[]=[];
  for(let minute=0;minute<s.durationMin;minute++) {
    const events=s.events.filter(e=>e.startMin<=minute&&minute<e.endMin);
    const gridLimitKW=Math.min(s.gridLimitKW,...events.filter(e=>e.kind==='grid-limit').map(e=>e.valueKW));
    const coolingLimitKW=Math.min(s.coolingLimitKW,...events.filter(e=>e.kind==='cooling-limit').map(e=>e.valueKW));
    const requestedITKW=events.find(e=>e.kind==='it-demand')?.valueKW??s.requestedITKW;
    const availableDischarge=Math.min(b.maxDischargeKW,Math.max(0,energy-minEnergy)*b.efficiency/dt);
    const admittedITKW=Math.min(requestedITKW,coolingLimitKW,Math.max(0,gridLimitKW+availableDischarge-s.overheadKW));
    const facilityDemandKW=admittedITKW+s.overheadKW;
    const discharge=Math.min(availableDischarge,Math.max(0,facilityDemandKW-gridLimitKW));
    energy=Math.max(minEnergy,energy-discharge*dt/b.efficiency);
    const unservedFacilityKW=Math.max(0,facilityDemandKW-gridLimitKW-discharge);
    const charge=discharge>0?0:Math.min(b.maxChargeKW,Math.max(0,gridLimitKW-facilityDemandKW),Math.max(0,b.capacityKWh-energy)/b.efficiency/dt);
    energy=Math.min(b.capacityKWh,energy+charge*dt*b.efficiency);
    const gridKW=Math.min(gridLimitKW,Math.max(0,facilityDemandKW-discharge)+charge);
    samples.push({minute,requestedITKW,admittedITKW,curtailedITKW:requestedITKW-admittedITKW,facilityDemandKW,facilityServedKW:facilityDemandKW-unservedFacilityKW,unservedFacilityKW,gridKW,gridLimitKW,coolingLimitKW,batteryKW:discharge-charge,energyKWh:energy,soc:b.capacityKWh>0?energy/b.capacityKWh:0});
  }
  const sum=(key:'requestedITKW'|'admittedITKW'|'curtailedITKW'|'unservedFacilityKW'|'gridKW')=>samples.reduce((n,r)=>n+r[key]*dt,0);
  return {solverVersion:OPERATIONS_SOLVER_VERSION,provenance:'simulated',scenario:s,samples,summary:{requestedITKWh:sum('requestedITKW'),admittedITKWh:sum('admittedITKW'),curtailedITKWh:sum('curtailedITKW'),unservedFacilityKWh:sum('unservedFacilityKW'),gridKWh:sum('gridKW'),peakGridKW:Math.max(...samples.map(r=>r.gridKW)),constrainedMinutes:samples.filter(r=>r.curtailedITKW>1e-6||r.unservedFacilityKW>1e-6).length,finalSoc:samples.at(-1)!.soc}};
}
export const operationsCsv=(r:OperationsResult):string=>{
 if(!r.samples.length)return 'provenance,solverVersion';
 const columns=(Object.keys(r.samples[0]) as (keyof OperationsSample)[]);
 return ['provenance,solverVersion,'+columns.join(','),...r.samples.map(s=>[r.provenance,r.solverVersion,...columns.map(c=>s[c])].join(','))].join('\n');
};
