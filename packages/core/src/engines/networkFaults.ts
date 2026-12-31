import {placeReplicas} from '../workload/rehearsal.ts';
import type {ComputeNode} from '../deploy/computeInventory.ts';
import type {TrafficReport, WorkloadAnalysis} from '../model/types.ts';
import {replayTrainingStep} from './traffic.ts';
import {workloadBottleneck,workloadCapacity,type workloadLinks,type ExperimentGraph,type ExperimentLink} from './networkExperiment.ts';

export interface NetworkFault {
  id: string;
  kind: 'nic'|'cable'|'server';
  host?: string;
  label: string;
  links: string[];
}

/** nicAt() numbers the physical adapter per node, then appends /lane for breakout.
 * Index the entire plan, including lanes on other rails and planes. */
export function networkFaultTargets(graph:ExperimentGraph) {
  const nodes=new Map(graph.nodes.map(n=>[n.id,n]));
  const servers=new Map<string,NetworkFault>();
  const cards=new Map<string,NetworkFault>();
  const byLink=new Map<string,NetworkFault[]>();
  for(const link of graph.links) {
    for(const [host,port] of [[link.from,link.fromPort],[link.to,link.toPort]]) {
      const node=nodes.get(host);
      if(node?.role!=='endpoint')continue;
      let server=servers.get(host);
      if(!server) {
        server={id:JSON.stringify(['server',host]),kind:'server',host,label:node.label,links:[]};
        servers.set(host,server);
      }
      server.links.push(link.id);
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
  return {byLink,cable,servers};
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


/** Fix the assignment for the whole replay. No migration onto spare hosts during an outage.
 * Inventory numbers nodes from zero, cable schedules start at N1. */
export function replayPlacement(nodes:ComputeNode[], workload:WorkloadAnalysis) {
  const hosts=new Map<string,{gpus:number;primary:number[];prefill:number[]}>();
  const participants=new Set<string>();
  const details=workload.details;
  const training=workload.stepTimeS!==undefined;
  const replicas=training?1:Number(details?.decodeReplicas);
  const gpusPerReplica=training?workload.gpus:Number(details?.decodeInstanceGpus);
  const prefillReplicas=Number(details?.prefillReplicas??0);
  const prefill=prefillReplicas?{replicas:prefillReplicas,gpusPerReplica:Number(details?.prefillInstanceGpus)}:undefined;
  if(![replicas,gpusPerReplica,...(prefill?[prefill.replicas,prefill.gpusPerReplica]:[])].every(n=>Number.isSafeInteger(n)&&n>0))return;
  const placement=placeReplicas(nodes,{replicas,gpusPerReplica,prefill,reservedGpusPerNode:0,topology:'cluster'},
    (node,stage,index,gpus)=>{
      const id=JSON.stringify([node.rackId,'N'+(node.index+1)]);
      const host=hosts.get(id)??{gpus:0,primary:[],prefill:[]};
      host.gpus+=gpus;
      host[stage].push(index);
      hosts.set(id,host);
      participants.add(id);
    });
  if(placement.waitingReplicas)return;
  return {hosts,participants,replicas,prefillReplicas,assigned:placement.assignedGpus};
}

export function serverImpact(plan:ReturnType<typeof replayPlacement>, workload:WorkloadAnalysis, active:FaultInterval[]) {
  if(!plan)return;
  const primary=new Set<number>(),prefill=new Set<number>();
  let lostGpus=0;
  for(const id of new Set(active.map(e=>e.target.host))) {
    const host=id&&plan.hosts.get(id);
    if(!host)continue;
    lostGpus+=host.gpus;
    host.primary.forEach(i=>primary.add(i));
    host.prefill.forEach(i=>prefill.add(i));
  }
  const base=workload.outputTokensPerSec;
  const pd=workload.pdProduction;
  const decodeCapacity=pd ? pd.decodeRequestsPerSec*pd.outputTokens : workload.outputCapacityTokensPerSec;
  const prefillCapacity=pd?.prefillRequestsPerSec===undefined?Infinity:pd.prefillRequestsPerSec*pd.outputTokens;
  // Surviving replicas retain their per-replica capacity. The original demand and fabric
  // ceilings still apply. A replica spanning several failed hosts is removed only once.
  const output=base===undefined||decodeCapacity===undefined?undefined:Math.min(base,
    primary.size?decodeCapacity*(plan.replicas-primary.size)/plan.replicas:Infinity,
    prefill.size&&Number.isFinite(prefillCapacity)?prefillCapacity*(plan.prefillReplicas-prefill.size)/plan.prefillReplicas:Infinity);
  return {lostGpus,output,primary:plan.replicas-primary.size,prefill:plan.prefillReplicas-prefill.size};
}

export function trainingFaultStep(report:TrafficReport,remaining:ReturnType<typeof workloadBottleneck>,
  scope:ReturnType<typeof workloadLinks>,active:FaultInterval[]) {
  // A missing rank prevents a synchronous step even when the modeled NIC time is zero.
  if(active.some(e=>e.target.host&&scope.nodes.has(e.target.host))&&report.stepTimeS>0)
    return {baseline:report.stepTimeS,step:null,throughput:0};
  return replayTrainingStep(report,remaining);
}

/** Piecewise steady-state estimates. Integrate only once per change in the set
 * of faults, including overlapping causes on one link. No project mutations. */
export function trainingFaultHistory(graph:ExperimentGraph,scope:ReturnType<typeof workloadLinks>,
  report:TrafficReport,events:FaultInterval[],duration:number, inference?:{plan:ReturnType<typeof replayPlacement>;workload:WorkloadAnalysis}) {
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
    const active=events.filter(e=>faultActive(e,start));
    let throughput:number;
    if(inference) {
      const output=serverImpact(inference.plan,inference.workload,active)?.output;
      if(output===undefined||!inference.workload.outputTokensPerSec)return;
      throughput=output/inference.workload.outputTokensPerSec;
    } else {
      const offline=new Set(active.flatMap(e=>e.target.links));
      const capacity=workloadCapacity(graph,scope,offline);
      const remaining=workloadBottleneck(graph,scope,offline,capacity);
      const result=trainingFaultStep(report,remaining,scope,active);
      if(!result)return;
      throughput=result.throughput;
    }
    intervals.push({start,end,throughput,lostSeconds});
    lostSeconds+=(end-start)*(1-throughput);
  }
  return intervals;
}
