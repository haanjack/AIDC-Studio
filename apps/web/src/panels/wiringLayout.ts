import {portAddressName, workloadLinks, type ExperimentGraph, type ExperimentGroup, type ExperimentLink, type ExperimentNode} from '@aidc/core';

export const tierOrder = ['core', 'spine', 'leaf', 'endpoint'] as const;

// Start at the hosts. A shared switch belongs to the drawing, but the
// other SUs cabled to it must not come back down into the same drawing.
export function unitWiring(graph:ExperimentGraph, racks:Set<string>) {
  const scope=workloadLinks(graph,[...racks]);
  return {
    nodes:graph.nodes.filter(n=>scope.nodes.has(n.id)),
    links:graph.links.filter(l=>scope.links.has(l.id)),
  };
}

export type Wiring = ReturnType<typeof unitWiring>;
export const peerId=(l:ExperimentLink,id:string)=>l.from===id?l.to:l.from;
export const localPort=(l:ExperimentLink,id:string)=>l.from===id?l.fromPort:l.toPort;
export const address=(node:ExperimentNode)=>node.label.split(' · ').at(-1)!;
const natural=new Intl.Collator('en',{numeric:true});

/** Use the downstream host groups, not the name of the rack where a
 * switch is mounted. A spine can be mounted in Pod 01 and serve both pods. */
export function servedAreas(graph:ExperimentGraph, membership:Map<string,ExperimentGroup>) {
  const areas=new Map<string,Set<ExperimentGroup>>();
  for(const n of graph.nodes) {
    const g=membership.get(n.id);
    if(n.role==='endpoint'&&g)areas.set(n.id,new Set([g]));
  }
  for(const role of ['leaf','spine','core']){
    for(const {from,to} of graph.links){
      const [parent,child]=membership.get(from)?.role===role?[from,to]:[to,from];
      if(membership.get(parent)?.role!==role||membership.get(child)?.role===role)continue;
      const below=areas.get(child);
      if(!below)continue;
      const served=areas.get(parent)??new Set<ExperimentGroup>();
      for(const group of below)served.add(group);
      areas.set(parent,served);
    }
  }
  return areas;
}

// P12/1 and P12/2 share a numbered port. UP1 on a management switch
// is a separate uplink, not another name for P1.
export function switchPorts(id:string, unit:NonNullable<ExperimentNode['unit']>, count:number, links:ExperimentLink[]) {
  const ports=new Map<string,ExperimentLink[]>();
  for(let i=1;i<=count;i++)ports.set('P'+i,[]);
  if(unit.fabricKey==='oob'){
    for(let i=1;i<=unit.downlinks+unit.uplinks-count;i++)ports.set('UP'+i,[]);
  }
  for(const link of links) {
    const name=portAddressName(localPort(link,id));
    const lanes=ports.get(name)??[];
    lanes.push(link);
    ports.set(name,lanes);
  }
  return [...ports];
}

type Bank = {
  key:string; label:string; members:ExperimentNode[]; cols:number;
  x:number; width:number;
};
type Row = {role:ExperimentNode['role']; count:number; top:number; height:number; banks:Bank[]};
type Terminal = {x:number; span:number; top:number; bottom:number};

/** Lay out device banks once per scope/width. Each cable has its own
 * terminal within its device's share of the bank, including parallel links. */
export function wiringLayout(wiring:Wiring, available:number, racks:Map<string,string>, route:boolean) {
  const rows:Row[]=[];
  const terminals=new Map<string,Terminal>();
  const left=76;
  let width=Math.max(available,680);
  const roles=new Map(wiring.nodes.map(n=>[n.id,n.role]));
  const flat=new Set(wiring.links.filter(l=>roles.get(l.from)===roles.get(l.to)).map(l=>roles.get(l.from)));
  for(const role of tierOrder){
    const members=wiring.nodes.filter(n=>n.role===role);
    if(!members.length)continue;
    const planes=new Set(members.map(n=>n.unit?.plane));
    const byBank=new Map<string,Bank>();
    for(const node of members){
      const unit=node.unit;
      const byRail=!route&&role==='leaf'&&unit?.rail!==undefined;
      const key=byRail?(planes.size>1?'Plane '+unit.plane:'Rail '+unit.rail):node.rackId;
      const bank=byBank.get(key)??{key,label:byRail?key:racks.get(key)??key,members:[],cols:0,x:0,width:0};
      bank.members.push(node);
      byBank.set(key,bank);
    }
    const banks=[...byBank.values()].sort((a,b)=>natural.compare(a.label,b.label));
    width=Math.max(width,left+banks.length*98);
    rows.push({role,count:members.length,top:0,height:0,banks});
  }
  let y=0;
  for(const row of rows){
    if(y)y+=route||rows.length>3?76:106;
    if(flat.has(row.role))y+=68;
    const pitch=Math.min((width-left)/row.banks.length,Math.max(220,...row.banks.map(b=>b.members.length*66)));
    row.top=y;
    row.banks.forEach((bank,i)=>{
      bank.width=pitch-7;
      bank.x=left+(width-left-pitch*row.banks.length)/2+i*pitch+3.5;
      bank.members.sort((a,b)=>natural.compare(a.label,b.label));
      const cell=row.role==='endpoint'?29:40;
      bank.cols=Math.min(bank.members.length,Math.max(1,Math.floor((bank.width-6)/cell)));
      // Even rows keep the two halves of an eight-host rack aligned.
      bank.cols=Math.ceil(bank.members.length/Math.ceil(bank.members.length/bank.cols));
      row.height=Math.max(row.height,26+Math.ceil(bank.members.length/bank.cols)*27);
    });
    for(const bank of row.banks){
      const span=(bank.width-6)/bank.members.length;
      bank.members.forEach((node,i)=>terminals.set(node.id,{x:bank.x+3+(i+.5)*span,span,top:y,bottom:y+row.height}));
    }
    y+=row.height;
  }

  const degree=new Map<string,number>(), cursor=new Map<string,number>();
  for(const l of wiring.links)for(const id of [l.from,l.to])degree.set(id,1+(degree.get(id)??0));
  function terminal(id:string) {
    const p=terminals.get(id)!;
    const i=cursor.get(id)??0;
    cursor.set(id,i+1);
    return {...p,x:+(p.x+p.span*.86*((i+.5)/degree.get(id)!-.5)).toFixed(2)};
  }
  const wires=wiring.links.map(link=>{
    const a=terminal(link.from),b=terminal(link.to);
    const [hi,lo]=a.top<=b.top?[a,b]:[b,a];
    const mid=(hi.bottom+lo.top)/2;
    const arc=hi.top-26-50*Math.abs(hi.x-lo.x)/width;
    const d=hi.top===lo.top
      ? `M${hi.x} ${hi.top}C${hi.x} ${arc} ${lo.x} ${arc} ${lo.x} ${lo.top}`
      : `M${hi.x} ${hi.bottom}C${hi.x} ${mid} ${lo.x} ${mid} ${lo.x} ${lo.top}`;
    return {link,d,tier:roles.get(a.top<=b.top?link.from:link.to)!};
  });
  return {rows,width,height:y,wires};
}
