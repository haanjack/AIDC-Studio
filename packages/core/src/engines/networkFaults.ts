import type {TrafficReport} from '../model/types.ts';
import {replayTrainingStep} from './traffic.ts';
import {workloadBottleneck,workloadCapacity,type workloadLinks,type ExperimentGraph,type ExperimentLink} from './networkExperiment.ts';

export interface NetworkFault {
  id: string;
  kind: 'nic'|'cable';
  label: string;
  links: string[];
}

/** nicAt() numbers the physical adapter per node, then appends /lane for breakout.
 * Index the entire plan, including lanes on other rails and planes. */
export function networkFaultTargets(graph:ExperimentGraph) {
  const nodes=new Map(graph.nodes.map(n=>[n.id,n]));
  const cards=new Map<string,NetworkFault>();
  const byLink=new Map<string,NetworkFault[]>();
  for(const link of graph.links) {
    for(const [host,port] of [[link.from,link.fromPort],[link.to,link.toPort]]) {
      const node=nodes.get(host);
      if(node?.role!=='endpoint')continue;
      const nic=/(?:^|:)((?:be|nic)\d+)(?:\/\d+)?$/.exec(port)?.[1];
      if(!nic)continue;
      const id=JSON.stringify(['nic',host,nic]);
      const card=cards.get(id)??{id,kind:'nic',label:node.label+' · '+nic,links:[]};
      card.links.push(link.id);
      cards.set(id,card);
      const list=byLink.get(link.id)??[];
      list.push(card);
      byLink.set(link.id,list);
    }
  }
  function cable(l:ExperimentLink):NetworkFault {
    const end=(id:string,port:string)=>nodes.get(id)!.label+' '+port.split(':').at(-1);
    return {id:JSON.stringify(['cable',l.id]),kind:'cable',links:[l.id],
      label:end(l.from,l.fromPort)+' ↔ '+end(l.to,l.toPort)};
  }
  return {byLink,cable};
}

export interface FaultInterval {target:NetworkFault; start:number; end?:number}

export function faultActive(event:FaultInterval,time:number) {
  return event.start<=time&&(event.end===undefined||time<event.end);
}

/** Half-open intervals in trace seconds. Rewinding to edit a past outage must
 * preserve subsequent outages. An immediate same-sample repair cancels a cut. */
export function toggleNetworkFault(events:FaultInterval[],target:NetworkFault,time:number) {
  const active=events.find(e=>e.target.id===target.id&&faultActive(e,time));
  if(active)return active.start===time?events.filter(e=>e!==active)
    :events.map(e=>e===active?{...e,end:time}:e);
  const end=events.find(e=>e.target.id===target.id&&e.start>time)?.start;
  return [...events,{target,start:time,end}].sort((a,b)=>a.start-b.start);
}


/** Piecewise steady-state estimates. Integrate only once per change in the set
 * of faults, including overlapping causes on one link. No project mutations. */
export function trainingFaultHistory(graph:ExperimentGraph,scope:ReturnType<typeof workloadLinks>,
  report:TrafficReport,events:FaultInterval[],duration:number) {
  const times=new Set([0,duration]);
  for(const event of events) {
    times.add(event.start);
    if(event.end!==undefined)times.add(event.end);
  }
  const boundaries=[...times].sort((a,b)=>a-b);
  const intervals:{start:number;end:number;throughput:number;lostSeconds:number}[]=[];
  let lostSeconds=0;
  for(let i=1;i<boundaries.length;i++) {
    const start=boundaries[i-1],end=boundaries[i];
    const offline=new Set(events.filter(e=>faultActive(e,start)).flatMap(e=>e.target.links));
    const capacity=workloadCapacity(graph,scope,offline);
    const remaining=workloadBottleneck(graph,scope,offline,capacity);
    const result=replayTrainingStep(report,remaining);
    if(!result)return;
    intervals.push({start,end,throughput:result.throughput,lostSeconds});
    lostSeconds+=(end-start)*(1-result.throughput);
  }
  return intervals;
}
