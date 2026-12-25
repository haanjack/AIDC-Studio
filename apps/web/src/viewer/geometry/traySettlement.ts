import type {Prim} from '@aidc/core';
import type {Vector3} from 'three';
import {barAxis} from './trayHardware.ts';

export type Loom={strands:Vector3[][];radiusM:number};
type Link={a:Node;b:Node;t:number;gap:number};
type Node={loom:Loom;i:number;drop:number;low:number;span:number;x0:number;x1:number;z0:number;z1:number;below:Link[];stamp:number};
const cell=(v:number)=>Math.floor(v/.04);
const key=(x:number,z:number)=>x*65536+z;

// Vertically project each bundle section onto the lower sweep. Keep the
// maximum travel to the first jacket surface, including off-centre contact.
function limit(upper:Node,a:Node,b:Node){
 const r=upper.loom.radiusM+a.loom.radiusM+.00013;
 const x0=Math.min(a.x0,b.x0)-r,x1=Math.max(a.x1,b.x1)+r;
 const z0=Math.min(a.z0,b.z0)-r,z1=Math.max(a.z1,b.z1)+r;
 if(upper.x1<x0||upper.x0>x1||upper.z1<z0||upper.z0>z1)return;
 let gap=Infinity,t=0;
 for(const line of upper.loom.strands){
  const p=line[upper.i];
  if(p.x<x0||p.x>x1||p.z<z0||p.z>z1)continue;
  for(const strand of a.loom.strands){
   const u=strand[a.i],v=strand[b.i];
   if(p.y<=Math.min(u.y,v.y)||p.y-Math.max(u.y,v.y)>gap+r)continue;
   const dx=v.x-u.x,dz=v.z-u.z,dy=v.y-u.y,x=p.x-u.x,z=p.z-u.z;
   const len=dx*dx+dz*dz;
   const f=len?(x*dx+z*dz)/len:0;
   const h2=r*r-(x-f*dx)**2-(z-f*dz)**2;
   if(h2<=0)continue;
   const s=len?Math.max(0,Math.min(1,f+dy*Math.sqrt(h2/(len*(len+dy*dy))))):+(dy>0);
   const rise=h2-len*(s-f)**2;
   // A grazing side contact cannot carry the run. Let it slip past
   // and let the jacket clearance pass resolve the lateral offset.
   if(rise<r*r*.36)continue;
   const d=p.y-u.y-s*dy;
   if(d<=0)continue;
   const g=d-Math.sqrt(rise);
   if(g<gap){gap=g;t=s;}
  }
 }
 if(gap<upper.drop)upper.below.push({a,b,t,gap:Math.max(0,gap)});
}

/** Move whole sections down together, preserving jacket order and both
 * rack ends. The final separation pass handles turns and individual fibres. */
export function settleTray(looms:Loom[],prims:readonly Prim[]){
 const beds=prims.flatMap(p=>{
  if(p.emitter!=='tray'||!barAxis(p))return [];
  return [{x:Math.min(p.a.x,p.b.x)-p.halfW,X:Math.max(p.a.x,p.b.x)+p.halfW,
   z:-Math.max(p.a.y,p.b.y)-p.halfW,Z:-Math.min(p.a.y,p.b.y)+p.halfW,
   y:p.a.z-p.halfH+Math.min(.012,2*p.halfH/3)}];
 });
 if(!beds.length)return;
 const bins=new Map<number,Node[]>();
 const rows=looms.map(loom=>{
  const {strands,radiusM:r}=loom;
  let prevX=0,prevZ=0;
  return strands[0].map((_,i):Node=>{
   let low=Infinity,x=Infinity,z=Infinity,X=-Infinity,Z=-Infinity;
   for(const line of strands){
    const p=line[i];
    low=Math.min(low,p.y-r);
    x=Math.min(x,p.x);X=Math.max(X,p.x);z=Math.min(z,p.z);Z=Math.max(Z,p.z);
   }
   const cx=(x+X)/2,cz=(z+Z)/2,span=Math.hypot(cx-prevX,cz-prevZ);
   prevX=cx;prevZ=cz;
   let drop=0;
   if(i>0&&i<strands[0].length-1)for(const bed of beds){
    if(cx<bed.x||cx>bed.X||cz<bed.z||cz>bed.Z||low<bed.y||low>bed.y+.09)continue;
    drop=Math.max(drop,low-bed.y-.00055);
   }
   return {loom,i,drop,low,span,x0:x,x1:X,z0:z,z1:Z,below:[],stamp:0};
  });
 });
 for(const row of rows)for(let i=1;i<row.length;i++){
  const a=row[i-1],b=row[i],r=a.loom.radiusM;
  const x=Math.min(a.x0,b.x0),X=Math.max(a.x1,b.x1);
  const z=Math.min(a.z0,b.z0),Z=Math.max(a.z1,b.z1);
  for(let u=cell(x-r);u<=cell(X+r);u++)for(let v=cell(z-r);v<=cell(Z+r);v++){
   const k=key(u,v),bin=bins.get(k)??[];
   bin.push(a);bins.set(k,bin);
  }
 }
 const byLoom=new Map(rows.map(row=>[row[0].loom,row]));
 let stamp=0;
 for(const row of rows)for(const node of row){
  if(!node.drop)continue;
  stamp++;
  const r=node.loom.radiusM+.00015;
  for(const line of node.loom.strands){
   const p=line[node.i];
   for(let u=cell(p.x-r);u<=cell(p.x+r);u++)for(let v=cell(p.z-r);v<=cell(p.z+r);v++){
    for(const a of bins.get(key(u,v))??[]){
     if(a.loom===node.loom||a.stamp===stamp)continue;
     a.stamp=stamp;
     limit(node,a,byLoom.get(a.loom)![a.i+1]);
    }
   }
  }
 }
 // Propagate the load from the bottom upwards, with a bounded approach
 // slope at crossovers and pinned guides.
 for(let pass=0;pass<32;pass++){
  let change=0;
  for(const row of rows){
   for(const node of row){
    const before=node.drop;
    for(const {a,b,t,gap} of node.below)node.drop=Math.min(node.drop,gap+a.drop*(1-t)+b.drop*t);
    change=Math.max(change,before-node.drop);
   }
   for(const direction of [1,-1]){
    for(let i=direction===1?1:row.length-2;i>0&&i<row.length-1;i+=direction){
     const p=row[i],q=row[i-direction],step=direction===1?p.span:q.span;
     const before=p.drop;
     p.drop=Math.min(p.drop,q.drop+Math.min(.24*step,Math.max(0,p.low-q.low+.19*step)));
     change=Math.max(change,before-p.drop);
    }
   }
  }
  if(change<.000001)break;
 }
 for(const row of rows)for(const {loom,i,drop} of row)if(drop)for(const line of loom.strands)line[i].y-=drop;
}

// A horizontal jacket must clear the whole rung even when another run
// squeezes the outside of the bend. Release the floor inside a guide.
export function trayFloor(prims:readonly Prim[]){
 const cuts=prims.filter(p=>p.emitter==='drop');
 const trays=prims.flatMap(p=>{
  const axis=barAxis(p);
  if(p.emitter!=='tray'||!axis)return [];
  const z=p.a.z-p.halfH+.012;
  return [{x:Math.min(p.a.x,p.b.x)-(axis==='y'?p.halfW:0),X:Math.max(p.a.x,p.b.x)+(axis==='y'?p.halfW:0),
   y:Math.min(p.a.y,p.b.y)-(axis==='x'?p.halfW:0),Y:Math.max(p.a.y,p.b.y)+(axis==='x'?p.halfW:0),
   z,cuts:cuts.filter(q=>Math.min(Math.abs(q.a.z-z),Math.abs(q.b.z-z))<.02)}];
 });
 return (points:Vector3[],radius:number)=>{
  const floor=new Float64Array(points.length).fill(-Infinity);
  for(let i=2;i<points.length-2;i++){
   const p=points[i];
   for(const bed of trays){
    if(p.x<bed.x||p.x>bed.X||-p.z<bed.y||-p.z>bed.Y||p.y<bed.z-.05||p.y>bed.z+.036)continue;
    let edge=Infinity;
    for(const cut of bed.cuts){
     const d=Math.max(Math.abs(p.x-cut.a.x),Math.abs(p.z+cut.a.y));
     edge=Math.min(edge,d-Math.min(.153,cut.halfW+.04));
    }
    const limit=bed.z+radius+.00058+Math.min(0,edge)*.8;
    floor[i]=Math.max(floor[i],limit);
    p.y=Math.max(p.y,limit);
   }
  }
  return floor;
 };
}
