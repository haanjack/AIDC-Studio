import * as THREE from 'three';
import type { Containment, Hall, ReviewCamera } from '@aidc/core';

function inside(x: number, y: number, polygon: { x: number; y: number }[]) {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x) result = !result;
  }
  return result;
}
export interface NativeCabinet { id: string; category: string; box: THREE.Box3; front: THREE.Vector3; depth: number; width: number }

/** Shared physical pick envelopes in world metres; callers never modify the source graph. */
export function nativeCabinets(root: THREE.Object3D): NativeCabinet[] {
  const cabinets: NativeCabinet[] = [];
  root.updateWorldMatrix(true,true);
  root.traverse(node => {
    if (!(node instanceof THREE.InstancedMesh) || !node.userData.pick) return;
    node.geometry.computeBoundingBox();
    const size = node.geometry.boundingBox!.getSize(new THREE.Vector3());
    for (let i=0; i<node.count; i++) {
      const matrix = new THREE.Matrix4(); node.getMatrixAt(i,matrix); matrix.premultiply(node.matrixWorld);
      cabinets.push({id:node.userData.equipmentIds?.[i] ?? node.uuid+':'+i,category:node.userData.category ?? '',
        box:node.geometry.boundingBox!.clone().applyMatrix4(matrix),front:new THREE.Vector3(0,0,-1).transformDirection(matrix),
        depth:size.z*new THREE.Vector3().setFromMatrixColumn(matrix,2).length(),width:size.x*new THREE.Vector3().setFromMatrixColumn(matrix,0).length()});
    }
  });
  return cabinets;
}

/** Eye-height viewpoints from real cabinet envelopes and aisle dimensions. Never rescale equipment. */
export function nativeInteriorViews(root: THREE.Object3D, source: ReviewCamera, hall: Hall, containments: Containment[] = [], aisleHints: Containment[] = containments) {
  if (hall.clearHeight < 1.9) throw new Error('This hall is too low for an eye-height walkthrough.');
  const cabinets = nativeCabinets(root), boxes = cabinets.filter(c=>c.box.min.y<1.8 && c.box.max.y>.02).map(c=>c.box);
  for (const c of containments) {
    const {x,y,w,d}=c.rect,t=.06;
    const add=(x0:number,y0:number,x1:number,y1:number)=>boxes.push(new THREE.Box3(new THREE.Vector3(x0,0,-y1),new THREE.Vector3(x1,c.height,-y0)));
    if(w>=d || c.endDoors){add(x,y-t,x+w,y+t);add(x,y+d-t,x+w,y+d+t);}
    if(d>w || c.endDoors){add(x-t,y,x+t,y+d);add(x+w-t,y,x+w+t,y+d);}
  }
  const radius=.23;
  const free=(x:number,z:number)=>{
    if(x<radius || x>hall.width-radius || z>-radius || z<-hall.depth+radius)return false;
    for(let i=0;i<8;i++){
      const px=x+Math.cos(i*Math.PI/4)*radius,py=-z+Math.sin(i*Math.PI/4)*radius;
      if(hall.outline?.length && !inside(px,py,hall.outline) || hall.holes?.some(h=>inside(px,py,h)))return false;
    }
    return !boxes.some(b=>x>b.min.x-radius && x<b.max.x+radius && z>b.min.z-radius && z<b.max.z+radius);
  };
  const position=new THREE.Vector3().fromArray(source.position),direction=new THREE.Vector3().fromArray(source.target).sub(position);
  const preserved=position.y>.8 && position.y<hall.clearHeight-.1 && free(position.x,position.z);
  const aim=position.clone();
  if(Math.abs(direction.y)>1e-6){const t=(1.7-position.y)/direction.y;if(t>0)aim.addScaledVector(direction,t);}
  aim.set(THREE.MathUtils.clamp(aim.x,radius,hall.width-radius),1.7,THREE.MathUtils.clamp(aim.z,-hall.depth+radius,-radius));
  const gpu=cabinets.filter(c=>c.category==='gpu-rack');
  const racks=gpu.length?gpu:cabinets.filter(c=>c.category.endsWith('-rack'));
  let aisle:{camera:ReviewCamera;score:number;id:string;kind:Containment['kind'];racks:NativeCabinet[]}|undefined;
  for(const c of aisleHints){
    if(c.height<1.9)continue;
    const {x,y,w,d}=c.rect,axis=w>=d?'x':'y',length=axis==='x'?w:d,margin=.4,distance=length-2*margin;
    if(distance<.6 || Math.min(w,d)<2*radius+.12)continue;
    const adjacent=racks.filter(r=>{
      const a0=axis==='x'?r.box.min.x:-r.box.max.z,a1=axis==='x'?r.box.max.x:-r.box.min.z;
      const p0=axis==='x'?-r.box.max.z:r.box.min.x,p1=axis==='x'?-r.box.min.z:r.box.max.x;
      const ca=axis==='x'?x:y,cp=axis==='x'?y:x,width=axis==='x'?d:w;
      return a1>ca && a0<ca+length && (Math.abs(p1-cp)<.18 || Math.abs(p0-cp-width)<.18);
    });
    if(!adjacent.length)continue;
    for(const sign of [1,-1]){
      const a=(axis==='x'?x:y)+(sign===1?margin:length-margin);
      const point=new THREE.Vector3(axis==='x'?a:x+w/2,1.7,-(axis==='x'?y+d/2:a));
      const heading=new THREE.Vector3(axis==='x'?sign:0,0,axis==='y'?-sign:0),steps=Math.ceil(distance/.1);
      if(!Array.from({length:steps+1},(_,i)=>i*distance/steps).every(t=>free(point.x+heading.x*t,point.z+heading.z*t)))continue;
      const ahead=adjacent.filter(r=>r.box.getCenter(new THREE.Vector3()).sub(point).dot(heading)>.75).length;
      if(!ahead)continue;
      const score=ahead*100-point.distanceToSquared(aim)*.001;
      if(!aisle || score>aisle.score)aisle={id:c.id,kind:c.kind,racks:adjacent,score,camera:{...source,position:point.toArray(),target:point.clone().addScaledVector(heading,Math.min(4,distance)).setY(1.4).toArray(),up:[0,1,0],verticalFovDeg:55}};
    }
  }
  let camera:ReviewCamera,selection:'preserved'|'gpu-aisle'|'service-row'|'clear-entrance';
  if(preserved){camera=structuredClone(source);selection='preserved';}
  else if(aisle){camera=aisle.camera;selection='gpu-aisle';}
  else{
    direction.y=0;if(direction.lengthSq()<1e-6)direction.set(1,0,0);direction.normalize();
    const directions=[0,Math.PI/4,-Math.PI/4,Math.PI/2,-Math.PI/2,Math.PI].map(a=>direction.clone().applyAxisAngle(new THREE.Vector3(0,1,0),a));
    const entrance=(p:THREE.Vector3)=>directions.find(d=>free(p.x,p.z) && [.5,1,2,3].every(t=>free(p.x+d.x*t,p.z+d.z*t)));
    let selected:THREE.Vector3|undefined,heading=entrance(aim);
    if(heading)selected=aim;
    for(let ring=1;!selected && ring<=Math.min(200,Math.ceil(Math.hypot(hall.width,hall.depth)*2));ring++){
      const count=Math.min(96,Math.ceil(2*Math.PI*ring));
      for(let i=0;i<count;i++){
        const point=new THREE.Vector3(aim.x+Math.cos(i*2*Math.PI/count)*ring*.5,1.7,aim.z+Math.sin(i*2*Math.PI/count)*ring*.5),candidate=entrance(point);
        if(candidate){selected=point;heading=candidate;break;}
      }
    }
    if(!selected)throw new Error('No clear eye-height entrance was found in this hall.');
    camera={...source,position:selected.toArray(),target:selected.clone().addScaledVector(heading!,3).toArray(),up:[0,1,0]};selection='clear-entrance';
  }
  const views:Record<string,ReviewCamera>={project:camera};
  if(aisle)views['gpu-aisle']=aisle.camera;
  const pool=aisle?.racks ?? racks;
  const middle=pool.reduce((sum,r)=>sum.add(r.box.getCenter(new THREE.Vector3())),new THREE.Vector3()).multiplyScalar(1/Math.max(1,pool.length));
  const ranked=[...pool].sort((a,b)=>a.box.getCenter(new THREE.Vector3()).distanceToSquared(middle)-b.box.getCenter(new THREE.Vector3()).distanceToSquared(middle));
  let focus=ranked[0];
  for(const candidate of ranked) {
    const face=candidate.box.getCenter(new THREE.Vector3()).addScaledVector(candidate.front,candidate.depth/2);
    face.y=THREE.MathUtils.clamp(candidate.box.getCenter(new THREE.Vector3()).y,.4,hall.clearHeight-.2);
    for(const distance of [2.1,1.8,1.5]){
      const point=face.clone().addScaledVector(candidate.front,distance).setY(1.7);
      if(!free(point.x,point.z) || !Array.from({length:12},(_,i)=>(distance-.25)*i/11).every(t=>free(point.x-candidate.front.x*t,point.z-candidate.front.z*t)))continue;
      views['service-row']={...source,position:point.toArray(),target:face.toArray(),up:[0,1,0],verticalFovDeg:60};focus=candidate;break;
    }
    if(views['service-row'])break;
  }
  if(focus)for(const [name,sign] of [['rack-front',1],['rack-rear',-1]] as const){
    const face=focus.box.getCenter(new THREE.Vector3()).addScaledVector(focus.front,focus.depth/2*sign).setY(1.45);
    for(const distance of [1.2,.9,.65,.45]){
      const point=face.clone().addScaledVector(focus.front,distance*sign).setY(1.7);
      if(!free(point.x,point.z))continue;
      views[name]={...source,position:point.toArray(),target:face.toArray(),up:[0,1,0],verticalFovDeg:50};break;
    }
  }
  // The hot aisle shows chassis backs. Begin an automatic inspection at the service face when
  // there is actual floor space, and retain the hot aisle as a separate named walkthrough.
  if(!preserved && aisle?.kind==='hot-aisle' && views['service-row']){
    camera=views['service-row'];views.project=camera;selection='service-row';
  }
  return {camera,views,selection,aisleId:aisle?.id,focusId:focus?.id};
}
export function nativeInteriorCamera(root:THREE.Object3D,source:ReviewCamera,hall:Hall,containments:Containment[]=[]):ReviewCamera {
  return nativeInteriorViews(root,source,hall,containments).camera;
}
