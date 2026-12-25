import {Vector3,Line3} from 'three';
import {threeToPlan} from '../coords.ts';

export type Jacket={points:Vector3[];radius:number;run:string};
export type SeatTest=(point:Vector3,radius:number)=>boolean;
export type Station={i:number;t:number;distance:number;length:number;low:Jacket};
export type Span={lines:Jacket[];samples:Station[];length:number};
const spanLimit=.375;
const position=(s:Station,line:Jacket,out:Vector3)=>out.lerpVectors(line.points[s.i-1],line.points[s.i],s.t);
export const witness=(span:Span)=>({
 kind:'check-support',part:span.lines[0].run,other:'tray',
 at:threeToPlan(position(span.samples[0],span.samples[0].low,new Vector3())),mm:Math.round(span.length*1000)
});
type Run={lines:Jacket[];dist:number[];seats:number[];gaps:Span[]};

// Distances use the bottom strand at each station, including around bends.
// A rising or falling leg breaks the level span but is not itself a bearing.
function survey(lines:Jacket[],seat:SeatTest):Run{
 const n=lines[0].points.length;
 if(lines.some(s=>s.points.length!==n))throw Error('Inconsistent section count for '+lines[0].run);
 const dist=[0],seats:number[]=[],gaps:Span[]=[];
 let samples:Station[]=[],length=0;
 const finish=()=>{
  if(samples.length)gaps.push({lines,samples,length});
  samples=[];length=0;
 };
 const p=new Vector3();
 for(let i=1;i<n;i++){
  const low=lines.reduce((u,v)=>u.points[i].y-u.radius<=v.points[i].y-v.radius?u:v);
  const a=low.points[i-1],b=low.points[i],len=a.distanceTo(b);
  dist.push(dist[i-1]+len);
  const inclined=Math.abs(a.y-b.y)>.035*len;
  if(inclined)finish();
  const steps=Math.max(1,Math.ceil(len/.01));
  for(let k=0;k<steps;k++){
   const t=(k+.5)/steps,distance=dist[i-1]+t*len;
   if(lines.some(s=>seat(p.lerpVectors(s.points[i-1],s.points[i],t),s.radius))){
    seats.push(distance);finish();continue;
   }
   samples.push({i,t,distance,length:len/steps,low});
   if(!inclined)length+=len/steps;
  }
  if(inclined)finish();
 }
 finish();
 return {lines,dist,seats,gaps};
}

type Chord={line:Jacket;run:Run;i:number};
const cell=(n:number)=>Math.floor(n/.025);
const key=(x:number,y:number,z:number)=>x*65536*65536+y*65536+z;

// Index only cells under suspect spans. A lower jacket must bear weight
// from above and lead back to steel. Mere adjacency never establishes support.
function neighbours(runs:Run[]){
 const bins=new Map<number,Chord[]>(),p=new Vector3();
 for(const run of runs)for(const {lines,samples} of run.gaps)for(const s of samples)for(const line of lines){
  position(s,line,p);
  bins.set(key(cell(p.x),cell(p.y),cell(p.z)),[]);
 }
 if(!bins.size)return bins;
 const margin=Math.max(...runs.map(r=>r.lines[0].radius))+.0005;
 for(const run of runs)for(const line of run.lines){
  const r=line.radius+margin;
  for(let i=1;i<line.points.length;i++){
   const a=line.points[i-1],b=line.points[i];
   let chord:Chord|undefined;
   for(let x=cell(Math.min(a.x,b.x)-r);x<=cell(Math.max(a.x,b.x)+r);x++)
    for(let y=cell(Math.min(a.y,b.y));y<=cell(Math.max(a.y,b.y)+r);y++)
     for(let z=cell(Math.min(a.z,b.z)-r);z<=cell(Math.max(a.z,b.z)+r);z++)
      bins.get(key(x,y,z))?.push(chord??={line,run,i});
  }
 }
 return bins;
}

function supported(seats:number[],d:number){
 let l=0,h=seats.length;
 while(l<h){const m=(l+h)>>>1;if(seats[m]<d)l=m+1;else h=m;}
 return seats[l]-d<=.005 || d-seats[l-1]<=.005 || seats[l]-seats[l-1]<=spanLimit;
}

export function inspectTraySupport(groups:Jacket[][],seat:SeatTest){
 const runs=groups.filter(g=>g.length).map(g=>survey(g,seat));
 if(!runs.some(r=>r.gaps.some(g=>g.length>spanLimit)))return {review:[],free:[]};
 // A short or sloping contact can carry a longer run above it. Only
 // resolve those outside the already grounded intervals.
 for(const run of runs)run.gaps=run.gaps.filter(g=>g.length>spanLimit||!supported(run.seats,g.samples[0].distance));
 const direct=runs.flatMap(r=>r.gaps);
 const bins=neighbours(runs);
 const p=new Vector3(),q=new Vector3(),segment=new Line3();
 const contacts=direct.map(span=>span.samples.map(s=>{
  const matches:{run:Run;d:number}[]=[];
  for(const upper of span.lines){
   position(s,upper,p);
   const nearby=bins.get(key(cell(p.x),cell(p.y),cell(p.z)))!;
   for(const {line,run,i} of nearby){
    if(run.lines===span.lines)continue;
    segment.set(line.points[i-1],line.points[i]);
    const t=segment.closestPointToPointParameter(p,true);
    segment.at(t,q);
    const r=line.radius+upper.radius;
    if(p.y-q.y<r*.5||p.distanceToSquared(q)>(r+.0005)**2)continue;
    matches.push({run,d:run.dist[i-1]+t*(run.dist[i]-run.dist[i-1])});
   }
  }
  return matches;
 }));
 const owners=new Map(runs.map(r=>[r.lines,r]));
 const via=direct.map(()=>new Map<number,string>());
 // Propagate only from already supported sections. An unseated stack
 // cannot turn into a support by mutual reference.
 let changed=true;
 while(changed){
  changed=false;
  direct.forEach((span,j)=>{
   const owner=owners.get(span.lines)!;
   contacts[j].forEach((list,k)=>{
    if(!list.length||via[j].has(k))return;
    const hit=list.find(({run,d})=>supported(run.seats,d));
    if(!hit)return;
    via[j].set(k,hit.run.lines[0].run);
    owner.seats.push(span.samples[k].distance);
    changed=true;
   });
   if(owners.get(direct[j+1]?.lines)!==owner)owner.seats.sort((a,b)=>a-b);
  });
 }
 const free:Span[]=[];
 const review=direct.flatMap((span,j)=>{
  if(span.length<=spanLimit)return [];
  const old=free.length;
  let samples:Station[]=[],length=0;
  const end=()=>{
   if(length>spanLimit)free.push({lines:span.lines,length,samples});
   length=0;samples=[];
  };
  span.samples.forEach((s,k)=>{
   if(via[j].has(k)){end();return;}
   samples.push(s);length+=s.length;
  });
  end();
  return {...witness(span),status:old===free.length?'stacked':via[j].size?'partial':'free',
   restsOn:[...new Set(via[j].values())]};
 });
 return {review,free};
}

export type SupportReport={
 review:ReturnType<typeof inspectTraySupport>['review'];
 remaining:ReturnType<typeof witness>[];
};

export function checkTraySupport(groups:Jacket[][],members:import('three').Box3[]):SupportReport{
 const grid=new Map<number,import('three').Box3[]>(),id=(x:number,z:number)=>x*65536+z;
 for(const box of members){
  for(let x=cell(box.min.x);x<=cell(box.max.x);x++)for(let z=cell(box.min.z);z<=cell(box.max.z);z++){
   const k=id(x,z),bin=grid.get(k)??[];
   bin.push(box);grid.set(k,bin);
  }
 }
 const {review,free}=inspectTraySupport(groups,(p,r)=>!!grid.get(id(cell(p.x),cell(p.z)))?.some(({min,max})=>
  p.x>min.x+.000002&&p.x<max.x-.000002&&p.z>min.z+.000002&&p.z<max.z-.000002&&
  max.y<=p.y&&max.y>=p.y-r-.0029));
 return {review,remaining:free.map(witness)};
}
