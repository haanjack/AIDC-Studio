import {cableSegmentDistanceSquared} from '../../apps/web/src/viewer/cablePathClearance.ts';
import * as T from 'three';

// Read the final merged geometry independently of the planner. Each jacket's
// longitudinal UV starts at zero. Opposite vertices give its axis and radius.
export function* renderedJackets(g:T.BufferGeometry){
 const {position,uv}=g.attributes;
 for(let i=0;i<position.count;){
  const first=i;
  while(i<position.count&&uv.getX(i)===0)i++;
  const width=i-first;
  if(width!==9&&width!==17)throw Error('Unexpected jacket ring width '+width);
  const points:T.Vector3[]=[];
  for(i=first;i<position.count;i+=width){
   if(i>first&&uv.getX(i)===0)break;
   points.push(new T.Vector3().fromBufferAttribute(position,i)
    .lerp(new T.Vector3().fromBufferAttribute(position,i+(width-1)/2),.5));
  }
  yield {points,radius:points[0].distanceTo(new T.Vector3().fromBufferAttribute(position,first))};
 }
}

// Broad phase over finite chords. Count each pair once and retain its first
// witness in viewer coordinates. Include distinct jackets of the same run.
export function jacketOverlaps(strands:readonly {points:T.Vector3[];radius:number;run:string;role:string}[],tray:boolean){
 const grid=new Map<number,[T.Vector3,T.Vector3,number][]>(),examples=[];
 let pairs=0;
 let deep=0,worst=0;
 for(const [i,s] of strands.entries()){
  const seen=new Set(),major=new Set();
  for(let k=1;k<s.points.length;k++){
   const a=s.points[k-1],b=s.points[k],d=s.radius;
   if(!tray&&Math.max(a.y,b.y)<s.points.at(-1)!.y-.475)continue;
   const lo=a.clone().min(b).addScalar(-d).divideScalar(.016).floor();
   const hi=a.clone().max(b).addScalar(d).divideScalar(.016).floor();
   for(let x=lo.x;x<=hi.x;x++)for(let y=lo.y;y<=hi.y;y++)for(let z=lo.z;z<=hi.z;z++){
    const key=x+65536*(y+65536*z),bin=grid.get(key)??[];
    for(const [c,e,j] of bin){
     const t=strands[j];
     if(i===j||major.has(j))continue;
     const hit=cableSegmentDistanceSquared(a,b,c,e);
     if(hit.distanceSquared>=(s.radius+t.radius-.000005)**2)continue;
     worst=Math.max(worst,s.radius+t.radius-Math.sqrt(hit.distanceSquared));
     if(hit.distanceSquared<((s.radius+t.radius)/2)**2){major.add(j);deep++;}
     if(seen.has(j))continue;
     seen.add(j);
     pairs++;
     if(examples.length<12)examples.push({strands:[i,j],routes:[s.run,t.run],roles:[s.role,t.role],
      xyzM:a.clone().lerp(b,hit.s).toArray(),distanceMm:1000*Math.sqrt(hit.distanceSquared)});
    }
    bin.push([a,b,i]);
    grid.set(key,bin);
   }
  }
 }
 return {pairs,deep,worstMm:worst*1000,examples};
}
