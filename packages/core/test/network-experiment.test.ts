import {describe,expect,it} from 'vitest';
import {buildExperimentGraph,testExperimentPath,type ExperimentGraph,type CableScheduleRow,type EquipmentInstance} from '../src/index.ts';

const node=(id:string)=>({id,rackId:id,hallId:'hall',label:id,role:(id==='b'||id==='c'?'leaf':'endpoint') as 'leaf'|'endpoint'});
const graph:ExperimentGraph={nodes:['a','b','c','d','isolated'].map(node),links:[
  {id:'ab',from:'a',to:'b',gbps:400,fromPort:'p1',toPort:'p1'},
  {id:'bd',from:'b',to:'d',gbps:400,fromPort:'p2',toPort:'p2'},
  {id:'ac',from:'a',to:'c',gbps:200,fromPort:'p3',toPort:'p3'},
  {id:'cd',from:'c',to:'d',gbps:200,fromPort:'p4',toPort:'p4'},
],unresolved:0};

describe('physical network connectivity experiments',()=>{
  it('finds an alternate path after one link or intermediate device fails',()=>{
    const before=JSON.stringify(graph);
    const link=testExperimentPath(graph,'a','d',['ab']);
    expect(link.baseline?.nodes).toEqual(['a','b','d']);
    expect(link.surviving?.nodes).toEqual(['a','c','d']);
    expect(link.surviving?.bottleneckGbps).toBe(200);
    expect(testExperimentPath(graph,'a','d',[],['b']).surviving?.nodes).toEqual(['a','c','d']);
    expect(JSON.stringify(graph)).toBe(before);
  });
  it('distinguishes an existing disconnection from a failure-induced one',()=>{
    const failure=testExperimentPath(graph,'a','d',['ab','ac']);
    expect(failure.baseline).not.toBeNull();expect(failure.surviving).toBeNull();
    const already=testExperimentPath(graph,'a','isolated',['ab']);
    expect(already.baseline).toBeNull();expect(already.surviving).toBeNull();
    expect(testExperimentPath(graph,'a','missing').valid).toBe(false);
    expect(testExperimentPath(graph,'a','d',['stale-link'])).toMatchObject({valid:false,surviving:null});
    expect(testExperimentPath(graph,'a','d',[],['stale-node'])).toMatchObject({valid:false,surviving:null});
  });
  it('treats endpoint failures and parallel physical links correctly',()=>{
    expect(testExperimentPath(graph,'a','d',[],['a']).surviving).toBeNull();
    const parallel={...graph,links:[graph.links[0],{...graph.links[0],id:'parallel'}]};
    expect(testExperimentPath(parallel,'a','b',['ab']).surviving?.links).toEqual(['parallel']);
    expect(testExperimentPath(parallel,'a','b',['ab','parallel']).surviving).toBeNull();
  });
  it('does not invent throughput for links with unknown speed',()=>{
    expect(testExperimentPath({...graph,links:graph.links.map(l=>({...l,gbps:0}))},'a','d').surviving?.bottleneckGbps).toBeNull();
  });
  it('normalizes node port aliases and leaves unresolved endpoints out of the graph',()=>{
    const equipment=[{id:'rack',tag:'GPU-01',hallId:'hall'},{id:'sw',tag:'NET-01',hallId:'hall'}] as EquipmentInstance[];
    const row=(port:string,toPort:string)=>({cableId:port,fromEndpoint:{equipmentId:'rack',port},toEndpoint:{equipmentId:'sw',port:toPort},speedGbps:400}) as CableScheduleRow;
    const rows=[row('U12:N01:nic0','U1:swp1'),row('N1:nic1','U1:swp2'),row('N2:nic0','?')];
    const result=buildExperimentGraph(rows,[],equipment);
    expect(result.links).toHaveLength(2);expect(result.unresolved).toBe(1);
    expect(result.links[0].from).toBe(result.links[1].from);
    expect(result.links[0].to).toBe(result.links[1].to);
    expect(new Set(result.links.map(l=>l.id)).size).toBe(2);
  });
});

it('does not invent an alternate route through a server with multiple NICs',()=>{
  const hostBridge={...graph,nodes:graph.nodes.map(n=>n.id==='c'?{...n,role:'endpoint' as const}:n)};
  expect(testExperimentPath(hostBridge,'a','d',['ab']).surviving).toBeNull();
});
