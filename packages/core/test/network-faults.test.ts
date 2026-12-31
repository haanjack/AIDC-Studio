import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {
  analyzeProject,buildCableSchedule,buildExperimentGraph,buildSwitchUnits,createGpuExampleProject,
  defaultTrainingWorkload,faultActive,networkFaultTargets,railTopology,replayTrainingStep,
  toggleNetworkFault,trainingFaultHistory,workloadBottleneck,workloadCapacity,workloadLinks,
  type FaultInterval,type NetworkFault,replayPlacement,workloadComputeNodes,serverImpact,
} from '../src/index.ts';

it('separates cable and NIC intervals across overlap, repair, rewind and edits',()=>{
  const cable:NetworkFault={kind:'cable',id:'c',label:'c',links:['a']};
  const card:NetworkFault={kind:'nic',id:'n',label:'n',links:['a','b']};
  let events:FaultInterval[]=[];
  const toggle=(target:NetworkFault,time:number)=>{events=toggleNetworkFault(events,target,time);};
  const lost=(time:number)=>new Set(events.filter(e=>faultActive(e,time)).flatMap(e=>e.target.links));
  toggle(cable,10);toggle(card,20);toggle(cable,30);toggle(card,40);
  expect(lost(9).size).toBe(0);
  expect([...lost(10)]).toEqual(['a']);
  expect([...lost(30)]).toEqual(['a','b']);
  expect(lost(40).size).toBe(0);
  toggle(cable,5);toggle(cable,7);
  expect(lost(8).size).toBe(0);
  expect(lost(10).size).toBe(1);
  toggle(card,50);toggle(card,50);
  expect(lost(50).size).toBe(0);
});

it('groups the four channels of one Helios adapter across distinct planes, never across hosts',()=>{
  const p=createGpuExampleProject('helios-mi455x',1008);
  const a=analyzeProject(p);
  const graph=buildExperimentGraph(buildCableSchedule(p,a).filter(l=>l.fabricKey==='scale-out'),buildSwitchUnits(p,a),p.equipment);
  const targets=networkFaultTargets(graph);
  const link=graph.links.find(l=>l.fromPort.endsWith(':be0/1'))!;
  const nic=targets.byLink.get(link.id)![0];
  expect(nic.links).toHaveLength(4);
  const channels=graph.links.filter(l=>nic.links.includes(l.id));
  expect(new Set(channels.map(l=>l.from))).toEqual(new Set([link.from]));
  const planes=new Map(graph.nodes.map(n=>[n.id,n.unit?.plane]));
  expect(new Set(channels.map(l=>planes.get(l.to))).size).toBe(4);
  expect(channels.reduce((v,l)=>v+l.gbps,0)).toBe(800);
  expect(targets.cable(link).links).toEqual([link.id]);
  const access=railTopology(graph).availability(new Set(nic.links));
  expect(access.filter(t=>t.access.count>t.access.active)).toHaveLength(4);
});

it('limits a synchronous MI355X job by host capacity and restores the exact baseline',()=>{
  const p=createGpuExampleProject('mi355x',512);
  p.workloads=[defaultTrainingWorkload('training')];
  const a=analyzeProject(p),report=a.network.traffic!;
  const graph=buildExperimentGraph(buildCableSchedule(p,a).filter(l=>l.fabricKey==='scale-out'),buildSwitchUnits(p,a),p.equipment);
  const server=graph.nodes.find(n=>n.role==='endpoint')!;
  const links=graph.links.filter(l=>l.from===server.id||l.to===server.id);
  const scope=workloadLinks(graph,[server.rackId]);
  function measure(offline:Set<string>){
    const capacity=workloadCapacity(graph,scope,offline);
    const remaining=workloadBottleneck(graph,scope,offline,capacity);
    return {remaining,...replayTrainingStep(report,remaining)!};
  }
  const outOfScope=graph.links.find(l=>!scope.links.has(l.id))!;
  expect(measure(new Set([outOfScope.id])).throughput).toBeCloseTo(1,10);
  const cuts=new Set([links[0].id]);
  const reduced=measure(cuts);
  expect(reduced.remaining.leaf).toBe(7/8);
  expect(reduced.step).toBeGreaterThan(report.stepTimeS);
  expect(reduced.throughput).toBeCloseTo(report.stepTimeS/reduced.step!);
  const target=networkFaultTargets(graph).cable(links[0]);
  const history=trainingFaultHistory(graph,scope,report,[{target,start:30,end:90}],600)!;
  expect(history.map(s=>s.start)).toEqual([0,30,90]);
  expect(history[2].lostSeconds).toBeCloseTo(60*(1-reduced.throughput));
  expect(history[2].throughput).toBeCloseTo(1);
  for(const l of links)cuts.add(l.id);
  expect(measure(cuts)).toMatchObject({step:null,throughput:0});
  cuts.clear();
  expect(measure(cuts).step).toBeCloseTo(report.stepTimeS,12);
  expect(replayTrainingStep(report,{leaf:null,spine:1,core:1})).toBeUndefined();
});

it.each([
  ['mi355x-amd',1024,8],['helios-mi455x',1008,32],['hgx-h100-air-4x',256,8],
] as const)('isolates one physical server across all rails of %s', (sku,count,channels)=>{
  const p=createGpuExampleProject(sku,count);
  if(sku!=='hgx-h100-air-4x')p.workloads=[defaultTrainingWorkload('training')];
  const a=analyzeProject(p);
  const graph=buildExperimentGraph(buildCableSchedule(p,a).filter(l=>l.fabricKey==='scale-out'),buildSwitchUnits(p,a),p.equipment);
  const targets=networkFaultTargets(graph);
  const workload=a.workloads[0];
  const plan=replayPlacement(workloadComputeNodes(p,a,p.workloads[0]),workload)!;
  const id=[...plan.participants][0];
  const server=targets.servers.get(id)!;
  const sibling=graph.nodes.find(n=>n.id!==id&&n.role==='endpoint'&&n.rackId===graph.nodes.find(h=>h.id===id)!.rackId)!;
  expect(server.links).toHaveLength(channels);
  expect(server.links).not.toContain(targets.servers.get(sibling.id)!.links[0]);
  expect(new Set(server.links)).toEqual(new Set(graph.links.filter(l=>l.from===id||l.to===id).map(l=>l.id)));
  const events=[{target:server,start:12,end:29}];
  const impact=serverImpact(plan,workload,events)!;
  expect(impact.lostGpus).toBe(plan.hosts.get(id)!.gpus);
  if(sku==='hgx-h100-air-4x'){
    expect(impact.output).toBe(0);
    const two=serverImpact(plan,workload,[...events,{target:targets.servers.get([...plan.participants][1])!,start:18}])!;
    expect(two.primary).toBe(0); // a single 16-GPU replica spans two servers
  }else{
    const scope=workloadLinks(graph,p.equipment.map(e=>e.id),plan.participants);
    const history=trainingFaultHistory(graph,scope,a.network.traffic!,events,60)!;
    expect(history.map(s=>s.throughput)).toEqual([1,0,1]);
    expect(history[2].lostSeconds).toBe(17);
  }
});

it('keeps the MI355X P/D assignment fixed and removes only replicas on the failed host',()=>{
  const p=JSON.parse(readFileSync(new URL('../../../examples/architecture/rail-tp4-ep1.aidc.json',import.meta.url),'utf8'));
  const a=analyzeProject(p),w=a.workloads[0];
  const plan=replayPlacement(workloadComputeNodes(p,a,p.workloads[0]),w)!;
  const graph=buildExperimentGraph(buildCableSchedule(p,a).filter(l=>l.fabricKey==='scale-out'),buildSwitchUnits(p,a),p.equipment);
  const host=[...plan.hosts].find(([,h])=>h.prefill.length===1)![0];
  const events=[{target:networkFaultTargets(graph).servers.get(host)!,start:10,end:40}];
  const result=serverImpact(plan,w,events)!;
  expect(result).toMatchObject({primary:2,prefill:2,lostGpus:4});
  expect(result.output).toBeCloseTo(w.pdProduction!.prefillRequestsPerSec!*2/3*1024);
  const history=trainingFaultHistory(graph,workloadLinks(graph,[]),a.network.traffic!,events,60,{plan,workload:w})!;
  expect(history[1].throughput).toBeCloseTo(result.output!/w.outputTokensPerSec!);
  expect(history[2].throughput).toBe(1);
  expect(history[2].lostSeconds).toBeCloseTo(30*(1-history[1].throughput));
});
