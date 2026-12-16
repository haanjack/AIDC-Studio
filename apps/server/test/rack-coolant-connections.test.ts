import {beforeAll,expect,it} from 'vitest';
import {Line3,Vector3} from 'three';
import {createGpuExampleProject,TCS_PIPE_CLEARANCE_M,type Vec3,analyzeProject,buildHallPrims,buildHallPipes,rowGroupsFromEquipment,planRackCoolantNetwork,createReferenceProject,rackCoolantConnections,type Project,type ProjectAnalysis} from '../../../packages/core/src/index.ts';
import {connectivityReview} from '../../web/src/viewer/connectivityReview.ts';
import {infrastructureReview} from '../../web/src/viewer/infrastructureReview.ts';
let project:Project,analysis:ProjectAnalysis;
beforeAll(()=>{project=createReferenceProject({pods:1,racksPerRow:1,calibrate:false}).project;analysis=analyzeProject(project);});

it('joins referenced supply/return endpoints exactly and preserves hydraulic runs and engineering inputs',()=>{
  const before=JSON.stringify({project,analysis}),hallId=project.halls[0].id;
  const prims=buildHallPrims(project,analysis,{hallId,detail:'pod'}),net=prims.pipes!;
  expect(net.rackConnections!.length).toBeGreaterThan(0);
  const original=JSON.stringify({runs:net.runs,fittings:net.fittings});
  expect(rackCoolantConnections(project,analysis,net)).toEqual(net.rackConnections);
  for (const connection of net.rackConnections!) {
    const centerline = connection.manifoldPoints!;
    expect(centerline[0]).toEqual(connection.points.at(-1));
    expect(centerline[0].z - centerline.at(-1)!.z).toBeGreaterThan(1);
  }
  expect(JSON.stringify({runs:net.runs,fittings:net.fittings})).toBe(original);
  const report=connectivityReview(project,analysis,hallId,prims);
  for(const c of net.rackConnections!){
    const branch=net.runs.find(r=>r.id===c.branchRunId)!;
    expect(branch.system).toBe(`tcs-${c.circuit}`);expect(c.points[0]).toEqual(branch.points.at(-1));
    const inspected=report.coolant.find(m=>m.equipmentId===c.equipmentId&&m.circuit===c.circuit)!;
    expect(c.points.at(-1)).toEqual(inspected.manifoldTop);
    expect(inspected.upstream).toBe('planned');expect(inspected.plannedLengthM).toBeGreaterThan(inspected.candidates[0].gapM);
    expect(prims.prims.filter(p=>p.refId===c.id)).toHaveLength(c.points.length-1);
    const landing=c.points.at(-2)!;
    expect(landing.x).toBe(c.points.at(-1)!.x);expect(landing.y).toBe(c.points.at(-1)!.y);
    expect(landing.z).toBeGreaterThan(c.points.at(-1)!.z);
    expect(c.points.every(p=>Object.values(p).every(Number.isFinite))).toBe(true);
  }
  expect(infrastructureReview(prims)?.rackConnections).toEqual(net.rackConnections);
  expect(JSON.stringify({project,analysis})).toBe(before);
});

it.each([128,512,1024])('keeps MI355X rack hoses clear of the opposite circuit at %i GPUs',count=>{
  const design=createGpuExampleProject('mi355x',count);
  const scene=buildHallPrims(design,analyzeProject(design),{hallId:design.halls[0].id,detail:'pod'});
  const connections=scene.pipes!.rackConnections!;
  const point=(p:Vec3)=>new Vector3(p.x,p.y,p.z);
  const pipes=scene.prims.filter(p=>p.emitter==='pipe').map(p=>({
    prim:p,line:new Line3(point(p.a),point(p.b)),
  }));
  const a=new Vector3(),b=new Vector3();
  for(const circuit of ['supply','return']){
    const hoses=connections.filter(c=>c.circuit===circuit);
    expect(new Set(hoses.map(c=>c.equipmentId)).size).toBe(count/64);
    const opposite=pipes.filter(p=>p.prim.system===(circuit==='supply'?'cdu-return':'cdu-supply'));
    expect(opposite.some(p=>p.prim.meta?.kind==='branch')).toBe(true);
    for(const hose of hoses){
      // A straight section between two clear bends used to cross the supply drop.
      for(let i=1;i<hose.points.length;i++){
        const span=new Line3(point(hose.points[i-1]),point(hose.points[i]));
        for(const {prim,line} of opposite){
          const clearance=hose.radiusM+prim.halfW+TCS_PIPE_CLEARANCE_M.value;
          if(span.distanceSqToLine3(line,a,b)<clearance**2-1e-10)
            throw new Error(`${hose.id} segment ${i} too close to ${prim.id}`);
        }
      }
    }
  }
});

it('rejects absent and ambiguous branch references without choosing a nearby pipe',()=>{
  const net=buildHallPrims(project,analysis,{hallId:project.halls[0].id,detail:'pod'}).pipes!;
  expect(rackCoolantConnections(project,analysis,{...net,fittings:[]})).toEqual([]);
  const c=net.rackConnections![0],branch=net.runs.find(r=>r.id===c.branchRunId)!;
  const duplicate={...branch,id:branch.id+'-duplicate'};
  const candidates=rackCoolantConnections(project,analysis,{...net,runs:[...net.runs,duplicate],fittings:[...net.fittings,{id:'duplicate-ref',kind:'isolation-valve',equipmentId:c.equipmentId,runId:duplicate.id,at:duplicate.points[0]}]});
  expect(candidates.find(p=>p.equipmentId===c.equipmentId&&p.circuit===c.circuit)).toBeUndefined();
});

it.each([0,90,180,270] as const)('retains exact local manifold endpoints at rack rotation %s',rotation=>{
  const changed=structuredClone(project),rack=changed.equipment.find(e=>e.id===buildHallPrims(project,analysis,{hallId:project.halls[0].id,detail:'pod'}).pipes!.rackConnections![0].equipmentId)!;
  rack.rotationDeg=rotation;rack.elevation=.2;
  const prims=buildHallPrims(changed,analysis,{hallId:changed.halls[0].id,detail:'pod'});
  const report=connectivityReview(changed,analysis,changed.halls[0].id,prims);
  const records=report.coolant.filter(c=>c.equipmentId===rack.id);
  expect(records).toHaveLength(2);expect(records.every(c=>c.upstream==='planned')).toBe(true);
});

it('keeps obstructed handoffs unresolved instead of drawing through a shaft',()=>{
  const net=buildHallPrims(project,analysis,{hallId:project.halls[0].id,detail:'pod'}).pipes!;
  const connection=net.rackConnections![0],point=connection.points[16],changed=structuredClone(project);
  changed.halls[0].keepouts.push({id:'connection-shaft',kind:'shaft',rect:{x:point.x-.03,y:point.y-.03,w:.06,d:.06}});
  expect(rackCoolantConnections(changed,analysis,net).find(c=>c.id===connection.id)).toBeUndefined();
});

it('separates inlet geometry while retaining every hydraulic identity, size, flow and fitting elevation',()=>{
 const hall=project.halls[0],network=buildHallPipes(project,hall,rowGroupsFromEquipment(hall.id,project.equipment)),before=JSON.stringify(network);
 const planned=planRackCoolantNetwork(project,analysis,network);
 expect(JSON.stringify(network)).toBe(before);
 expect(planned.runs.map(({points,...r})=>r)).toEqual(network.runs.map(({points,...r})=>r));
 expect(planned.fittings.map(({at,...f})=>f)).toEqual(network.fittings.map(({at,...f})=>f));
 for(const [i,f]of planned.fittings.entries()){
  expect(f.at.z).toBe(network.fittings[i].at.z);
  const run=planned.runs.find(r=>r.id===f.runId);
  if(run?.kind!=='branch')continue;
  const a=run.points[0],b=run.points.at(-1)!,t=(f.at.z-a.z)/(b.z-a.z);
  expect(f.at.x).toBeCloseTo(a.x+(b.x-a.x)*t,7);expect(f.at.y).toBeCloseTo(a.y+(b.y-a.y)*t,7);
 }
});
