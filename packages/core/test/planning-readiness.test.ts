import {describe,expect,it} from 'vitest';
import {analyzeProject,analyzeReadiness,createShowcaseProject,supplyAt,serviceGroupAt,validatePlanning,captureScheduleBaseline,scheduleChanges} from '../src/index.ts';

const project=createShowcaseProject(), analysis=analyzeProject(project);
const delivery=()=>{const p=structuredClone(project);p.planning={mode:'delivery',supplyPolicy:'n-1'};p.site.utility.forEach(f=>{f.status='confirmed';});return p;};
describe('reference design and dated delivery admission',()=>{
  it('requires no utility or schedule choice for a reference design and never claims live capacity',()=>{
    const p=structuredClone(project);p.planning={mode:'reference'};p.site.utility=[];
    const a=analyzeProject(p),r=analyzeReadiness(p,a);
    expect(r.plannedGPUs).toBe(8960);expect(r.serviceableGPUs).toBeNull();expect(r.admittedGPUs).toBeNull();
    expect(a.issues.filter(i=>i.severity==='error'&&i.id.startsWith('power-utility'))).toEqual([]);
  });
  it('keeps 8960 planned GPUs but refuses operation when supply cannot carry even fixed support loads',()=>{
    const p=delivery();p.site.utility.forEach(f=>{f.capacityMVA=.1;});
    const r=analyzeReadiness(p,analysis);
    expect(r.plannedGPUs).toBe(8960);expect(r.admittedGPUs).toBe(0);expect(r.serviceableGPUs).toBe(0);
    expect(r.racks.every(r=>r.blockers.includes('supply'))).toBe(true);
  });
  it('excludes assumed, proposed and future feeds and respects a single-substation contingency',()=>{
    const p=delivery(),date=analysis.schedule.readyForServiceDate;
    expect(supplyAt(p,date).availableMVA).toBe(25);
    p.site.utility[0].status='proposed';expect(supplyAt(p,date).availableMVA).toBe(0);
    p.site.utility[0].status='confirmed';p.site.utility[0].availableFrom='2099-01-01';expect(supplyAt(p,date).availableMVA).toBe(0);
    p.planning!.supplyPolicy='normal';expect(supplyAt(p,date).availableMVA).toBe(25);
  });
  it('admits whole racks under confirmed supply while distinguishing unfinished installation',()=>{
    const p=delivery(),before=JSON.stringify(p),r=analyzeReadiness(p,analysis);
    expect(r.serviceableGPUs).toBe(8960);expect(JSON.stringify(p)).toBe(before);
    const early=analyzeReadiness(p,analysis,p.schedule.projectStart);expect(early.installedGPUs).toBe(0);expect(early.serviceableGPUs).toBe(0);
    p.planning!.reservePct=50;const limited=analyzeReadiness(p,analysis);expect(limited.admittedGPUs).toBeLessThan(8960);expect(limited.admittedGPUs!%64).toBe(0);
  });
  it('does not double-book a shared feeder when wave-specific feed routes restrict access',()=>{
    const p=delivery();p.planning!.supplyPolicy='normal';p.site.utility[0].capacityMVA=5;p.site.utility[1].capacityMVA=100;
    p.schedule.waves.forEach(w=>{w.utilityFeedIds=[p.site.utility[0].id];});
    const r=analyzeReadiness(p,analysis);expect(r.supply.availableMVA).toBe(105);expect(r.admittedGPUs).toBeLessThan(8960);
  });
  it('uses a declared spare and scopes a facility failure to linked racks without adding power capacity',()=>{
    const p=delivery(),rack=project.equipment.find(e=>e.catalogId==='amd-mi355x-dlc-8x')!;
    const assets=project.equipment.filter(e=>e.catalogId.includes('cdu')).slice(0,2);expect(assets).toHaveLength(2);
    const group={id:'loop-a',name:'Loop A',service:'liquid' as const,rackIds:[rack.id],redundancy:'n+1' as const,units:assets.map(e=>({assetId:'equipment:'+e.id,capacityKW:200}))};
    p.planning!.serviceGroups=[group];expect(serviceGroupAt(p,group,analysis.schedule.readyForServiceDate).capacityKW).toBe(200);
    p.planning!.incidents=[{id:'failure',assetId:group.units[0].assetId,start:p.schedule.projectStart,reason:'Pump failure',source:'Manual exercise'}];
    expect(analyzeReadiness(p,analysis).serviceableGPUs).toBe(8960);
    p.planning!.incidents.push({...p.planning!.incidents[0],id:'failure2',assetId:group.units[1].assetId});
    const failed=analyzeReadiness(p,analysis);expect(failed.serviceableGPUs).toBe(8960-64);expect(failed.racks.find(r=>r.id===rack.id)?.blockers).toContain('group:loop-a');
  });
  it('keeps baseline dates fixed after a dated vendor delay',()=>{
    const p=delivery();p.schedule.baseline=captureScheduleBaseline(analysis.schedule,'2026-11-07T00:00:00Z');
    const task=analysis.schedule.tasks.find(t=>t.id==='proc-xfmr')!;
    p.schedule.adjustments=[{id:'vendor',taskId:task.id,kind:'delivery',delayDays:30,reason:'Updated factory slot',source:'Vendor notice',recordedAt:'2026-11-07T00:00:00Z'}];
    const a=analyzeProject(p),row=scheduleChanges(p,a.schedule).find(r=>r.task.id===task.id)!;
    expect(row.deltaDays).toBe(30);expect(row.baseline?.end).toBe(task.end);expect(p.schedule.baseline.tasks.find(t=>t.id===task.id)?.end).toBe(task.end);
  });
  it('rejects invalid dates and unbounded settings',()=>{
    expect(()=>validatePlanning({mode:'delivery',asOf:'2028-02-30'})).toThrow();
    expect(()=>validatePlanning({mode:'delivery',reservePct:NaN})).toThrow();
  });
  it('keeps fixed liquid cooling budgets binding even when utility supply is ample',()=>{
    const p=delivery();p.halls.forEach(h=>{h.liquidCoolingBudgetKW=0;});const r=analyzeReadiness(p,analysis);
    expect(r.admittedGPUs).toBe(0);expect(r.racks.every(row=>row.blockers.some(b=>b.startsWith('hall-liquid:')))).toBe(true);
  });
});
