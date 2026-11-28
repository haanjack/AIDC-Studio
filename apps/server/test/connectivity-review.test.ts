import {beforeAll,expect,it} from 'vitest';
import {analyzeProject,buildHallPrims,cableRunPaths,cableViewRows,createGpuExampleProject,createReferenceProject,rackCableGroups,resolveCatalog,withCatalog,type CableRun,type HallPrims,type Project,type ProjectAnalysis} from '../../../packages/core/src/index.ts';
import {connectivityReview} from '../../web/src/viewer/connectivityReview.ts';

let project:Project,analysis:ProjectAnalysis,prims:HallPrims,hallId:string;
beforeAll(()=>{
  project=createReferenceProject().project;hallId=project.halls[0].id;
  withCatalog(resolveCatalog(project),()=>{
    analysis=analyzeProject(project);prims=buildHallPrims(project,analysis,{hallId,detail:'pod'});
  });
});

it('reconciles schedule legs against run quantities, type totals and BOM without treating endpoints or tray samples as extra cables',()=>{
  const before=JSON.stringify({project,analysis,prims}),review=connectivityReview(project,analysis,hallId,prims);
  expect(review.summary.scheduledLinks).toBeGreaterThan(0);
  expect(review.reconciliation.every(t=>t.consistent)).toBe(true);
  expect(review.reconciliation.reduce((n,t)=>n+t.scheduleCount,0)).toBe(analysis.network.cableRuns.reduce((n,r)=>n+r.count,0));
  expect(review.links.filter(l=>l.state==='active')).toHaveLength(review.summary.scheduledLinks);
  expect(Object.values(review.summary.byRoute).reduce((a,b)=>a+b,0)).toBe(review.summary.scheduledLinks);
  expect(review.trays.every(t=>t.physicalCableCount===null&&t.fillRatio===null)).toBe(true);
  expect(review.limits.countUnit).toBe('point-to-point-schedule-leg');
  expect(JSON.stringify({project,analysis,prims})).toBe(before);
});

it('excludes disabled and conflicted rows and exposes stale BOM/run quantities instead of forcing agreement',()=>{
  const changed=structuredClone(analysis),rows=withCatalog(resolveCatalog(project),()=>cableViewRows(project,changed)).slice(0,3).map(r=>structuredClone(r));
  expect(rows).toHaveLength(3);rows[1].state='disabled';rows[2].state='conflict';rows[2].problems=['port-occupied'];
  changed.network.cablePlan={rows,baseline:[],topologyChanged:true};
  const review=connectivityReview(project,changed,hallId,prims);
  expect(review.summary.scheduledLinks).toBe(1);expect(review.summary.inactiveRows).toBe(2);
  expect(review.summary.projectReconciled).toBe(false);
  expect(review.links.filter(l=>l.route==='inactive')).toHaveLength(2);
  expect(review.links.find(l=>l.state==='conflict')?.issues).toContain('port-occupied');
});

it('does not silently accept a schedule cable beyond its catalogue reach',()=>{
  const changed=structuredClone(analysis),rows=withCatalog(resolveCatalog(project),()=>cableViewRows(project,changed)).slice(0,1).map(r=>structuredClone(r));
  rows[0].lengthM=1000000;changed.network.cablePlan={rows,baseline:[],topologyChanged:false};
  const review=connectivityReview(project,changed,hallId,prims);
  expect(review.links[0].issues).toContain('cable-reach');
  expect(review.links[0].lengthM).toBe(1000000);
});

it('keeps a manifold unbound even when an unreferenced pipe terminates exactly at its top',()=>{
  const original=connectivityReview(project,analysis,hallId,prims),manifold=original.coolant.find(m=>m.candidates.length>0);
  expect(manifold).toBeDefined();
  const changed=structuredClone(prims),candidate=changed.pipes!.runs.find(r=>r.id===manifold!.candidates[0].runId)!;
  delete changed.pipes!.rackConnections;
  changed.pipes!.runs.push({...structuredClone(candidate),id:'unrelated-pipe-at-the-same-point',points:[{...manifold!.manifoldTop,z:manifold!.manifoldTop.z+.5},{...manifold!.manifoldTop}]});
  const reviewed=connectivityReview(project,analysis,hallId,changed).coolant.find(m=>m.equipmentId===manifold!.equipmentId&&m.circuit===manifold!.circuit)!;
  expect(reviewed.upstream).toBe('unbound');expect(reviewed.candidates).toEqual(manifold!.candidates);
  expect(reviewed.candidates.every(c=>c.gapM>0)).toBe(true);
});

it('retains shared generic cage addresses without counting them as a verified breakout harness',()=>{
  const review=connectivityReview(project,analysis,hallId,prims);
  expect(review.sharedCages.length).toBeGreaterThan(0);
  const cage=review.sharedCages[0];expect(new Set(cage.ports).size).toBeGreaterThan(1);
  expect(cage.breakout).toBe('unverified');
  expect(review.links.some(l=>l.a.sharedCageId===cage.id||l.b.sharedCageId===cage.id)).toBe(true);
  expect(review.limits.installedCount).toBe('unverified');
});

it('rejects a mixed hall coordinate system instead of combining unrelated pipe positions',()=>{
  expect(()=>connectivityReview(project,analysis,'missing-hall',prims)).toThrow('Unknown connectivity review hall');
  expect(()=>connectivityReview(project,analysis,hallId,{...prims,hallId:'other-hall'})).toThrow('another hall');
});

it('keeps identically named front-end/storage services and different media/speeds in separate bundles while retaining merged source identities',()=>{
  const base=analysis.network.cableRuns.find(r=>r.count>1&&r.fromId!==r.toId)!;
  const a:CableRun={...base,id:'front-a',fabric:'Same display label',fabricKey:'frontend',count:3};
  const runs:CableRun[]=[a,{...a,id:'storage',fabricKey:'storage',count:5},{...a,id:'front-b',count:2},
    {...a,id:'other-medium',cableTypeId:'test-different-medium',count:7},{...a,id:'other-speed',speedGbps:(a.speedGbps??100)*2,count:1}];
  const before=structuredClone(runs);
  const geometry=withCatalog(resolveCatalog(project),()=>cableRunPaths(project.halls[0],project.equipment,runs,project.trays));
  expect(geometry.paths).toHaveLength(4);
  expect(geometry.paths.find(p=>p.runId==='front-a')).toMatchObject({count:5,sourceRunIds:['front-a','front-b']});
  expect(geometry.paths.find(p=>p.runId==='storage')).toMatchObject({count:5,sourceRunIds:['storage']});
  expect(geometry.paths.reduce((n,p)=>n+p.count,0)).toBe(18);expect(runs).toEqual(before);
});

it.each([true,false])('joins ports from every source run to a homogeneous bundle, explicit IDs %s',(explicitIds)=>{
  const changed=structuredClone(analysis),all=withCatalog(resolveCatalog(project),()=>cableViewRows(project,changed));
  const run=changed.network.cableRuns.find(r=>r.count>=2&&r.fromId!==r.toId&&all.filter(row=>row.runId===r.id).length>=2)!;
  const rows=all.filter(row=>row.runId===run.id).slice(0,2).map(r=>structuredClone(r));
  rows[0].runId='split-a';rows[1].runId='split-b';
  if(!explicitIds)for(const row of rows)delete row.runId;
  changed.network.cableRuns=[{...run,id:'split-a',count:1},{...run,id:'split-b',count:1}];
  changed.network.cablePlan={rows,baseline:[],topologyChanged:false};
  const result=withCatalog(resolveCatalog(project),()=>rackCableGroups(project,changed,hallId,{detail:true}));
  expect(result.unknown).toBe(0);expect(result.groups).toHaveLength(4);
  expect(result.groups.every(g=>g.connectedToRoute&&g.routing==='overhead')).toBe(true);
});

it.each([['dgx-b300', 576], ['mi355x', 512]] as const)(
  'routes the %s rack rows and perimeter management links on registered trays', (id, gpus) => {
    const design = createGpuExampleProject(id, gpus);
    const review = connectivityReview(design, analyzeProject(design), design.halls[0].id, null);
    expect(review.summary.projectReconciled).toBe(true);
    expect(review.summary.byIssue['port-speed-mismatch'] ?? 0).toBe(0);
    expect(review.summary.byRoute['registered-tray'] + review.summary.byRoute['rack-local']).toBe(review.summary.scheduledLinks);
    expect(review.links.some(link => link.trayIds.some(id => id.startsWith('tray-mgmt-')))).toBe(true);
  });
