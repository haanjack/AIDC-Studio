import {describe,expect,it} from 'vitest';
import {
  experimentImpact,groupExperiment,testExperimentPath,railTopology,leafConnections,workloadLinks,workloadCapacity,workloadFrame,
  type SwitchUnit,
  type ExperimentNode,type EquipmentInstance,type ExperimentGraph,
} from '../src/index.ts';

function node(id:string,role:ExperimentNode['role'],rackId=id,hallId='hall'):ExperimentNode {
  return {id,rackId,hallId,role,label:id};
}
const link=(id:string,from:string,to:string,gbps=400)=>({id,from,to,gbps,fromPort:'P1',toPort:'P2'});

describe('physical topology grouping',()=>{
  it('keeps all devices across repeated SU numbers, halls, shared spines and untagged pods',()=>{
    const hosts=Array.from({length:512},(_,i)=>node('host'+i,'endpoint','rack'+Math.floor(i/8)));
    const racks=Array.from({length:64},(_,i)=>({
      id:'rack'+i,meta:{suInstance:1+Math.floor(i/8)%4,suDefinitionId:i<32?'a':'b'},
    }));
    const equipment=[...racks,{id:'pod',podId:'P1'},{id:'shared',podId:'P1'}] as EquipmentInstance[];
    const graph:ExperimentGraph={nodes:[...hosts,node('other','endpoint','pod','other'),
      node('shared','spine'),node('leaf','leaf','pod')],links:[],unresolved:0};
    const {groups,membership}=groupExperiment(graph,equipment,'unit');
    expect(membership.size).toBe(515);
    expect(groups.filter(g=>g.scope==='su').map(g=>g.members.length)).toEqual(Array(8).fill(64));
    expect(membership.get('leaf')?.scope).toBe('pod');
    expect(membership.get('shared')?.scope).toBe('shared');
    expect(groupExperiment(graph,equipment,'hall').groups).toHaveLength(4);
    expect(groupExperiment(graph,equipment,'rack').groups).toHaveLength(67);
  });

  it('counts reversed and parallel uplinks once, including a cut on the failed switch',()=>{
    const graph:ExperimentGraph={nodes:[node('a','leaf'),node('b','leaf'),node('x','spine'),node('y','spine')],
      links:[link('ax','a','x'),link('xa','x','a'),link('bx','b','x'),link('ay','a','y'),link('yb','y','b')],
      unresolved:0};
    const {membership,ports}=groupExperiment(graph,[],'unit');
    expect(ports.get('a')?.map(l=>l.id)).toEqual(['ax','xa','ay']);
    const path=testExperimentPath(graph,'a','b',['ax'],['x']).surviving!;
    expect(path.nodes).toEqual(['a','y','b']);
    const impact=experimentImpact(graph,membership,'x','ax',path.links);
    expect(impact.offline.size).toBe(3);
    expect(impact.uplinks).toEqual({count:5,active:2,ratedGbps:2000,activeGbps:800});
    expect(impact.bundles).toHaveLength(1);
    expect(impact.bundles[0]).toMatchObject({...impact.uplinks,onPath:true});
    expect(experimentImpact(graph,membership,'','',[]).all.activeGbps).toBe(2000);
  });

  it('retains internal links and reports unknown capacity only for totals including an unrated cable',()=>{
    const graph:ExperimentGraph={nodes:[node('a','endpoint'),node('b','endpoint'),node('c','endpoint')],
      links:[link('ab','a','b',0),link('bc','b','c')],unresolved:0};
    const {membership}=groupExperiment(graph,[],'hall');
    const impact=experimentImpact(graph,membership,'','ab',[]);
    expect(impact.bundles[0].from).toBe(impact.bundles[0].to);
    expect(impact.all).toEqual({count:2,active:1,ratedGbps:null,activeGbps:400});
    expect(impact.uplinks.count).toBe(0);
  });
});

it('separates pods within a single SU and preserves the hall view',()=>{
  const graph:ExperimentGraph={nodes:[node('a','endpoint'),node('b','endpoint')],links:[],unresolved:0};
  const equipment:EquipmentInstance[]=graph.nodes.map(n=>({
    id:n.id,hallId:n.hallId,catalogId:'gpu',tag:n.label,rotationDeg:0,position:{x:0,y:0},podId:n.id,meta:{suInstance:1},
  }));
  expect(groupExperiment(graph,equipment,'unit').groups.map(g=>g.podId)).toEqual(['a','b']);
  expect(groupExperiment(graph,equipment,'pod').groups).toHaveLength(2);
  expect(groupExperiment(graph,equipment,'hall').groups).toHaveLength(1);
});

it('follows the wired rail and plane, even across parallel cables or a shared core',()=>{
  const leaf=(id:string,rail:number,plane=1)=>({...node(id,'leaf'),unit:{rail,plane,fabricKey:'scale-out'} as SwitchUnit});
  const graph:ExperimentGraph={nodes:[node('a','endpoint'),node('b','endpoint'),leaf('l',0),leaf('m',1),
    leaf('n',0,2),node('s','spine'),node('c','core')],unresolved:0,links:[
    link('al','a','l'),link('la','l','a'),link('am','a','m'),link('bn','b','n'),
    link('ls','l','s'),link('ms','m','s'),link('ns','n','s'),link('sc','s','c')]};
  const attached=leafConnections(graph,new Set(['al','ls'])).get('l')!;
  expect(attached.hosts.size).toBe(1);
  expect(attached.liveHosts.size).toBe(1);
  expect([attached.liveUplinks,attached.uplinks]).toEqual([0,1]);
  expect(leafConnections(graph,new Set(['al','la'])).get('l')!.liveHosts.size).toBe(0);
  const map=railTopology(graph);
  expect(map.options).toHaveLength(3);
  expect(map.select('',1).links.map(l=>l.id)).toEqual(['al','la','am','ls','ms','sc']);
  expect(map.select('',2).links.map(l=>l.id)).toEqual(['bn','ns','sc']);
  expect(map.select('')).toBe(graph);
  const rail=map.select(map.options[0][0]);
  expect(rail.links.map(l=>l.id)).toEqual(['al','la','ls','sc']);
  expect(map.availability(new Set(['al']))[0].hosts).toBe(1);
  expect(map.availability(new Set(['al','la','ls'])).map(r=>[r.hosts,r.up])).toEqual([[0,0],[1,1],[1,1]]);
  expect(testExperimentPath(rail,'a','s',[],['l']).surviving).toBeNull();
  expect(testExperimentPath(graph,'a','s',[],['l']).surviving?.nodes).toEqual(['a','m','s']);
  const scope=workloadLinks(graph,['a']);
  expect(scope.nodes.has('n')).toBe(false);
  const cap=workloadCapacity(graph,scope,new Set(['ls','sc']));
  const frame=workloadFrame({t:5,leafGBps:5,leafUtilization:.1,spineGBps:2,spineUtilization:.3,
    coreGBps:1,coreUtilization:.2,scaleUpGBps:0,scaleUpUtilization:0},cap);
  expect(frame.spine).toEqual({demand:2,utilization:.3,projected:.6});
  expect(frame.core.projected).toBeNull();
  expect(railTopology({...graph,nodes:[node('x','leaf')],links:[]}).options).toHaveLength(0);
});


it('keeps unassigned core switches shared even when their physical rack hosts devices of an SU',()=>{
  const graph:ExperimentGraph={nodes:[
    {...node('c','core','mixed'),unit:{role:'core'} as SwitchUnit},node('h','endpoint','mixed')
  ],unresolved:0,links:[]};
  const racks:EquipmentInstance[]=[{
    id:'mixed',hallId:'hall',catalogId:'mixed',tag:'NET1',position:{x:0,y:0},rotationDeg:0,
    meta:{suInstance:1},podId:'pod-01',
  }];
  const {membership}=groupExperiment(graph,racks,'unit');
  expect(membership.get('c')?.scope).toBe('shared');
  expect(membership.get('h')?.scope).toBe('su');
  expect(groupExperiment(graph,racks,'rack').membership.get('c')?.scope).toBe('rack');
});
