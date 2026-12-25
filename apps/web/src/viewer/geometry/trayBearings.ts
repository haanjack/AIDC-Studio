import type {Vector3} from 'three';
import type {Jacket} from './traySupport.ts';
import {trayStrandPoints,trayStations,type TrayDimensions} from '../assets/industrialGeometry.ts';
import {trayRunCurve,type TrayPlan} from '../trayCableRouting.ts';

type Segment={a:Vector3;b:Vector3;r:number};
const cell=(v:number)=>Math.floor(v/.25);

// Index the actual swept jackets, including bends, once per hall.
export function trayGroups(plan?:TrayPlan){
 const groups:Jacket[][]=[];
 for(const run of plan?.paths??[]){
  if(run.blocked)continue;
  const path=trayRunCurve(run.points,run.registered,run.envelopeM);
  if(path.getLength()<.05)continue;
  // Use the rendered strands so the opening follows the settled bend.
  const radiusM=run.jacketRadiusM;
  const strands=trayStrandPoints(path,radiusM,run.sampleCount);
  groups.push(strands.map(points=>({points,radius:radiusM,run:run.runId})));
 }
 return groups;
}

export function trayBearingIndex(groups:Jacket[][]){
 const grid=new Map<number,Segment[]>();
 for(const group of groups){
  const strands=group.map(s=>s.points);
  const r=group[0].radius+.00025; // allow for mesh rounding at tangential contacts
  for(const line of strands)for(let i=1;i<line.length;i++){
   const a=line[i-1],b=line[i],s={a,b,r};
   for(let x=cell(Math.min(a.x,b.x)-r);x<=cell(Math.max(a.x,b.x)+r);x++)
    for(let y=cell(Math.min(-a.z,-b.z)-r);y<=cell(Math.max(-a.z,-b.z)+r);y++){
     const key=x*65536+y,bin=grid.get(key)??[];
     bin.push(s);grid.set(key,bin);
    }
  }
 }
 return grid;
}

export function trayBearings(grid:ReturnType<typeof trayBearingIndex>,axis:'x'|'y',mid:number,c:number,base:number,
 dims:TrayDimensions,add:(lo:number,hi:number,left:number,right:number,bottom:number,top:number)=>void){
 const {width,length,height,rungOpenings=[]}=dims;
 if(!grid.size||length<.06)return;
 const half=width/2-Math.min(.012,width/8,height/3);
 const n=Math.ceil(2*half/.003),pitch=2*half/n;
 const clearance=(x:number,w:number)=>{
  const at=mid+x;
  // Only the footprint directly over the riser needs a permanent
  // opening. Use the chord clearance for the curved approaches.
  const throat=dims.throats?.reduce((r,[atX,half])=>
    Math.abs(x-atX)<half+w?Math.max(r,half):r,0)??0;
  const bed=new Array<number>(n).fill(Infinity);

  // Conservative underside over the whole footprint, not just the centre.
  for(let u=cell(at-w);u<=cell(at+w);u++)for(let v=cell(c-half);v<=cell(c+half);v++){
   for(const {a,b,r} of grid.get(axis==='x'?u*65536+v:v*65536+u)??[]){
    if(Math.max(a.y,b.y)+r<base||Math.min(a.y,b.y)-r>base+height)continue;
    const p=axis==='x'?a.x:-a.z,q=axis==='x'?b.x:-b.z;
    if(Math.min(p,q)>at+w+r||Math.max(p,q)<at-w-r)continue;
    // Clip long sloping chords to the inflated rung footprint before
    // measuring the underside. A distant low endpoint is not the seat.
    const t0=Math.abs(q-p)>1e-10?Math.max(0,Math.min(1,(at-p-Math.sign(q-p)*(w+r))/(q-p))):0;
    const t1=Math.abs(q-p)>1e-10?Math.max(0,Math.min(1,(at-p+Math.sign(q-p)*(w+r))/(q-p))):1;
    const u0=axis==='x'?-a.z:a.x,u1=axis==='x'?-b.z:b.x;
    const l=u0+(u1-u0)*t0,h=u0+(u1-u0)*t1;
    const y0=a.y+(b.y-a.y)*t0,y1=a.y+(b.y-a.y)*t1;
    const first=Math.max(0,Math.floor((Math.min(l,h)-r-c+half)/pitch));
    const last=Math.min(n-1,Math.floor((Math.max(l,h)+r-c+half)/pitch));
    const bottom=Math.min(y0,y1)-r-base;
    for(let j=first;j<=last;j++)bed[j]=Math.min(bed[j],bottom);
   }
  }
  // Keep a clear throat. A split rung must always be anchored at a rail.
  const free=(j:number)=>bed[j]>=.0121&&(!throat||Math.abs((j+.5)*pitch-half)>=throat+pitch/2);
  let left=0,right=n;
  while(left<n&&free(left))left++;
  while(right>left&&free(right-1))right--;
  return {left,right};
 };
 const w=.0125;
 let previous:{x:number;split:boolean}|undefined;
 // Put the bordering rungs flush with each opening instead of losing
 // a whole bay when the riser falls between regular rung stations.
 const stations=trayStations(length);
 for(const [centre,radius] of dims.throats??[])for(const side of [-1,1]){
  if(radius<.09)continue;
  const edge=centre+side*Math.min(.182,radius+.07);
  if(Math.abs(edge)>length/2-w)continue;
  const nearest=stations.find(s=>Math.abs(s.x-edge)<2*w);
  if(!nearest)stations.push({x:edge,primary:false});
  else if(!nearest.primary||rungOpenings.some(([a,b])=>nearest.x+w>=a&&nearest.x-w<=b)){
    nearest.x=edge;nearest.primary=false;
  }
 }
 for(const {x,primary} of stations.sort((a,b)=>a.x-b.x)){
  const at=mid+x;
  const opening=rungOpenings.some(([a,b])=>x+w>=a&&x-w<=b);
  const {left,right}=clearance(x,w);
  const split=left<right;
  // Frame the waterfall on both sides. Check the entire bay so a bend
  // between two clear rungs cannot intersect the longitudinal member.
  if(previous&&(split||previous.split)&&x-previous.x>2*w){
   const bay=clearance((previous.x+x)/2,(x-previous.x)/2+w);
   const lo=mid+previous.x+w,hi=at-w;
   const l=c-half+bay.left*pitch,r=c-half+bay.right*pitch;
   if(bay.left>0)add(lo,hi,Math.max(c-half,l-.018),l,base,base+.012);
   if(bay.right<n)add(lo,hi,r,Math.min(c+half,r+.018),base,base+.012);
  }
  previous={x,split};
  const cross=(i:number,j:number)=>{
   if(j<=i)return;
   const start=c-half+i*pitch,end=c-half+j*pitch;
   if(!primary||opening)add(at-w,at+w,start,end,base,base+.012);
  };
  cross(0,left);cross(right,n);
 }
}
