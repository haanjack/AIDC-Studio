import {expect,it} from 'vitest';
import {
  analyzeProject,buildCableSchedule,buildExperimentGraph,buildSwitchUnits,createGpuExampleProject,
  defaultTrainingWorkload,faultActive,networkFaultTargets,railTopology,replayTrainingStep,
  toggleNetworkFault,trainingFaultHistory,workloadBottleneck,workloadCapacity,workloadLinks,
  type FaultInterval,type NetworkFault,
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
