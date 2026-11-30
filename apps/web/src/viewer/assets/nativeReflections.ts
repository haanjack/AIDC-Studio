import * as THREE from 'three';
import type { Containment, Hall, NativeReflectionVolume, NativeReflectionVolumes } from '@aidc/core';
import { validateNativeReflectionVolumes } from '@aidc/core';
import { nativeCabinets } from './nativeCamera.ts';

function inside(x:number,y:number,polygon:{x:number;y:number}[]) {
  let result=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
    const a=polygon[i],b=polygon[j];
    if((a.y>y)!==(b.y>y) && x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)result=!result;
  }
  return result;
}

/** Layout-derived static visual volumes, with free capture origins and bounded row segments. */
export function nativeReflectionVolumes(root:THREE.Object3D,hall:Hall,containments:Containment[]=[]):NativeReflectionVolumes {
  const cabinets=nativeCabinets(root), racks=cabinets.filter(c=>c.category.endsWith('-rack'));
  const blockers=cabinets.map(c=>c.box.clone());
  for(const k of hall.keepouts??[])if(k.kind==='column'||k.kind==='shaft') {
    const r=k.rect;blockers.push(new THREE.Box3(new THREE.Vector3(r.x,0,-r.y-r.d),new THREE.Vector3(r.x+r.w,hall.clearHeight,-r.y)));
  }
  for(const c of containments) {
    const {x,y,w,d}=c.rect,t=.06;
    const add=(x0:number,y0:number,x1:number,y1:number)=>blockers.push(new THREE.Box3(new THREE.Vector3(x0,0,-y1),new THREE.Vector3(x1,c.height,-y0)));
    if(w>=d||c.endDoors){add(x,y-t,x+w,y+t);add(x,y+d-t,x+w,y+d+t);}
    if(d>w||c.endDoors){add(x-t,y,x+t,y+d);add(x+w-t,y,x+w+t,y+d);}
  }
  const inRoom=(p:THREE.Vector3)=>p.x>.12&&p.x<hall.width-.12&&p.z<-.12&&p.z>-hall.depth+.12
    && (!hall.outline?.length||inside(p.x,-p.z,hall.outline)) && !hall.holes?.some(h=>inside(p.x,-p.z,h));
  const free=(p:THREE.Vector3)=>{
    for(let i=0;i<8;i++)if(!inRoom(p.clone().add(new THREE.Vector3(Math.cos(i*Math.PI/4)*.12,0,Math.sin(i*Math.PI/4)*.12))))return false;
    return !blockers.some(b=>p.y>b.min.y-.12&&p.y<b.max.y+.12&&p.x>b.min.x-.12&&p.x<b.max.x+.12&&p.z>b.min.z-.12&&p.z<b.max.z+.12);
  };
  const volumes:NativeReflectionVolume[]=[];
  const add=(v:NativeReflectionVolume)=>{if(volumes.length<1024&&free(new THREE.Vector3().fromArray(v.capture)))volumes.push(v);};
  for(const c of containments) {
    const {x,y,w,d}=c.rect,alongX=w>=d,length=alongX?w:d,width=alongX?d:w;
    const adjacent=racks.filter(r=>r.box.distanceToPoint(new THREE.Vector3(THREE.MathUtils.clamp(r.box.getCenter(new THREE.Vector3()).x,x,x+w),r.box.getCenter(new THREE.Vector3()).y,-THREE.MathUtils.clamp(-r.box.getCenter(new THREE.Vector3()).z,y,y+d)))<.25);
    if(!adjacent.length||length<.7||width<.5)continue;
    const top=Math.min(hall.clearHeight,c.roof?c.height:hall.clearHeight),eye=Math.min(1.5,top-.3);
    if(eye<.5)continue;
    const n=Math.ceil(length/4);
    for(let i=0;i<n;i++) {
      const a=(i+.5)*length/n;
      const capture=new THREE.Vector3(alongX?x+a:x+w/2,eye,-(alongX?y+d/2:y+a));
      // Keep the captured corridor below its real roof; extend only into its boundary surfaces.
      add({id:`aisle:${c.id}:${i}`,kind:'aisle',sourceIds:[c.id],center:[capture.x,(top-.08)/2,capture.z],
        size:[length/n+.2,top+.08,width+.2],rotationYRad:alongX?0:Math.PI/2,capture:capture.toArray()});
    }
  }
  type Face={id:string;front:THREE.Vector3;right:THREE.Vector3;n:number;a:number;b:number;bottom:number};
  const faces:Face[]=racks.flatMap(r=>[1,-1].map(sign=>{
    const front=r.front.clone().multiplyScalar(sign);front.y=0;front.normalize();
    const right=new THREE.Vector3(-front.z,0,front.x),center=r.box.getCenter(new THREE.Vector3());
    return {id:r.id,front,right,n:center.dot(front)+r.depth/2,a:center.dot(right)-r.width/2,b:center.dot(right)+r.width/2,bottom:r.box.min.y};
  }));
  const used=new Set<Face>();
  for(const face of faces) {
    if(used.has(face))continue;
    const row=faces.filter(f=>!used.has(f)&&face.front.dot(f.front)>.9999&&Math.abs(face.n-f.n)<.08&&Math.abs(face.bottom-f.bottom)<.1).sort((a,b)=>a.a-b.a);
    row.forEach(f=>used.add(f));
    const runs:Face[][]=[];
    for(const f of row){const run=runs.at(-1);if(!run||f.a>run.at(-1)!.b+.3)runs.push([f]);else run.push(f);}
    for(const run of runs) {
      const first=run[0];
      const start=first.a,end=Math.max(...run.map(f=>f.b)),count=Math.ceil((end-start)/4),bottom=Math.max(0,face.bottom),top=hall.clearHeight;
      if(top-bottom<.6)continue;
      const eye=Math.min(bottom+1.5,top-.3);
      for(let i=0;i<count;i++) {
        const a=start+i*(end-start)/count,b=start+(i+1)*(end-start)/count,t=(a+b)/2;
        const at=(along:number,distance:number)=>face.right.clone().multiplyScalar(along).addScaledVector(face.front,face.n+distance).setY(eye);
        const inner=at(t,.35);
        // Contained corridors already have a roof-aware volume. Do not place a second tall one inside.
        if(containments.some(c=>inner.x>c.rect.x-.08&&inner.x<c.rect.x+c.rect.w+.08&&-inner.z>c.rect.y-.08&&-inner.z<c.rect.y+c.rect.d+.08))continue;
        let width=0;
        for(let distance=.3;distance<=1.8001;distance+=.15) {
          if(![a+Math.min(.2,(b-a)/3),t,b-Math.min(.2,(b-a)/3)].every(along=>free(at(along,distance))))break;
          width=distance;
        }
        if(width<.6)continue;
        const capture=at(t,width*.55),center=at(t,(width-.12)/2).setY((bottom+top-.08)/2);
        // Opposing rows may describe the same open corridor; retain one capture when origins coincide.
        if(volumes.some(v=>new THREE.Vector3().fromArray(v.capture).distanceTo(capture)<.5))continue;
        add({id:`service:${first.id}:${face.front.x.toFixed(4)}:${face.front.z.toFixed(4)}:${i}`,kind:'service',sourceIds:[...new Set(run.filter(f=>f.b>=a&&f.a<=b).map(f=>f.id))],
          center:center.toArray(),size:[b-a+.2,top-bottom+.08,width+.12],rotationYRad:Math.atan2(-face.front.x,-face.front.z),capture:capture.toArray()});
      }
    }
  }
  return validateNativeReflectionVolumes({schema:'aidc.reflection-volumes/1',units:'m',axes:'glTF-y-up',hallId:hall.id,volumes});
}
