import {expect,it} from 'vitest';
import * as THREE from 'three';
import {analyzeProject,createReferenceProject,findCatalogItem,rackCableGroups,rackSlotMap,rackDeviceLayout} from '../../../packages/core/src/index.ts';
import {cableRadialSegments,cableTubeGeometry,rackPatchPath,roundedPath} from '../../web/src/viewer/cableGeometry.ts';
import {jacketBundleGeometry} from '../../web/src/viewer/assets/industrialGeometry.ts';

const three=(p:{x:number;y:number;z:number})=>new THREE.Vector3(p.x,p.z,-p.y);
const flatten=(c:THREE.Curve<THREE.Vector3>):THREE.Curve<THREE.Vector3>[]=>c instanceof THREE.CurvePath?c.curves.flatMap(flatten):[c];
function curvatureRadius(c:THREE.Curve<THREE.Vector3>,t:number){
 const e=1e-5,a=c.getPoint(t-e),b=c.getPoint(t),d=c.getPoint(t+e);
 const first=d.clone().sub(a).multiplyScalar(.5/e),second=d.clone().add(a).addScaledVector(b,-2).multiplyScalar(1/e**2);
 const cross=first.clone().cross(second).length();return cross<1e-9?Infinity:first.length()**3/cross;
}

/** Sample the entire cord, including the internal manager and roof entry. Body
 * boxes are conservative planning envelopes, not detailed connector/rail CAD. */
function bodyClearance(project:ReturnType<typeof createReferenceProject>['project'],groups:ReturnType<typeof rackCableGroups>['groups']){
 const bodies=new Map(project.equipment.map(rack=>{
  const item=findCatalogItem(rack.catalogId);
  return [rack.id,item?{rack,devices:rackDeviceLayout(item,rackSlotMap(item,undefined,findCatalogItem),findCatalogItem).devices.filter(d=>['server','network','storage','power'].includes(d.kind))}:undefined] as const;
 }));
 let minimum=Infinity,samples=0;
 for(const group of groups){
  const {rack,devices}=bodies.get(group.rackId)!,angle=rack.rotationDeg*Math.PI/180;
  const path=rackPatchPath(group.points.map(three),group.leadGuides?.map(three));
  for(const curve of flatten(path))for(const p of curve.getPoints(Math.max(2,Math.ceil(curve.getLength()/.004)))){
   const dx=p.x-rack.position.x,dy=-p.z-rack.position.y,x=Math.cos(angle)*dx+Math.sin(angle)*dy,depth=-Math.sin(angle)*dx+Math.cos(angle)*dy,height=p.y-(rack.elevation??0);
   for(const d of devices){
    const distance=Math.hypot(Math.max(0,Math.abs(x)-d.widthM/2),Math.max(0,d.frontM-d.depthM-depth,depth-d.frontM),Math.max(0,d.baseM-height,height-d.baseM-d.heightM));
    minimum=Math.min(minimum,distance-group.termination.radiusM);
   }
   samples++;
  }
 }
 return {minimum,samples};
}

it('keeps the complete six-rack cords clear of device bodies, including the lower neighbouring server at the rear',()=>{
 const project=createReferenceProject({pods:1,racksPerRow:3,calibrate:false}).project,before=JSON.stringify(project),analysis=analyzeProject(project);
 const groups=rackCableGroups(project,analysis,project.halls[0].id,{detail:true,limit:65536}).groups;
 const checked=bodyClearance(project,groups);
 expect(groups.length).toBeGreaterThan(3000);expect(checked.samples).toBeGreaterThan(100000);
 expect(checked.minimum).toBeGreaterThan(.003);expect(JSON.stringify(project)).toBe(before);
});

it.each(['amd-mi355x-dlc-8x','amd-mi355x-air-4x'])('keeps %s service leads outside device bodies after cabinet rotation and elevation',catalogId=>{
 const project=createReferenceProject({pods:1,racksPerRow:3,calibrate:false}).project;
 const rack=project.equipment.find(e=>findCatalogItem(e.catalogId)?.category==='gpu-rack')!;
 rack.catalogId=catalogId;rack.elevation=.3;
 const analysis=analyzeProject(project);
 for(const rotation of [0,90,180,270] as const){
  rack.rotationDeg=rotation;const before=JSON.stringify(project);
  const groups=rackCableGroups(project,analysis,rack.hallId,{rackIds:[rack.id],detail:true,limit:65536}).groups;
  expect(groups.some(g=>g.termination.attachment==='aoc')).toBe(true);
  expect(groups.some(g=>g.termination.attachment==='rj45')).toBe(true);
  expect(bodyClearance(project,groups).minimum).toBeGreaterThan(.001);
  expect(JSON.stringify(project)).toBe(before);
 }
});

it('retains round, non-folded strand sweeps through a short roof entry and a change of bending plane',()=>{
 // Dimensions from an actual six-rack manager branch; the second fixture also
 // changes plane. Check rendered strand rings rather than only the centre curve.
 const fixtures=[[[0,0,0],[0,.16,0],[-.2705,.16,-.2213157],[-.2705,.2984,-.2213157]],[[0,0,0],[0,.16,0],[.25,.16,0],[.25,.16,.25],[.25,.4,.25]]];
 const radius=.01243427163572966,strandRadius=radius*.28;
 for(const fixture of fixtures){
  const path=roundedPath(fixture.map(p=>new THREE.Vector3(...p)),.14),geometry=jacketBundleGeometry(path,radius,true),position=geometry.attributes.position;
  try{
   const radialSegments=cableRadialSegments(true),ringSize=radialSegments+1;
   const verticesPerStrand=position.count/7,rings=verticesPerStrand/ringSize;
   expect(Number.isInteger(rings)).toBe(true);let minRadius=Infinity,maxRoundnessError=0;
   for(let strand=0;strand<7;strand++){
    const centers:THREE.Vector3[]=[];
    for(let ring=0;ring<rings;ring++){
     const offset=strand*verticesPerStrand+ring*ringSize,center=new THREE.Vector3();
     for(let j=0;j<radialSegments;j++)center.add(new THREE.Vector3().fromBufferAttribute(position,offset+j));center.multiplyScalar(1/radialSegments);centers.push(center);
     for(let j=0;j<radialSegments;j++)maxRoundnessError=Math.max(maxRoundnessError,Math.abs(new THREE.Vector3().fromBufferAttribute(position,offset+j).distanceTo(center)-strandRadius));
    }
    for(let i=1;i<centers.length-1;i++){
     const a=centers[i-1],b=centers[i],c=centers[i+1],cross=b.clone().sub(a).cross(c.clone().sub(a)).length();
     if(cross>1e-12)minRadius=Math.min(minRadius,a.distanceTo(b)*b.distanceTo(c)*c.distanceTo(a)/(2*cross));
    }
   }
   expect(maxRoundnessError).toBeLessThan(1e-6);expect(minRadius).toBeGreaterThan(strandRadius*3);
  }finally{geometry.dispose();}
 }
});

it('avoids pinched bends along every physical port path in the six-rack example, preserving sockets and project data',()=>{
 const project=createReferenceProject({pods:1,racksPerRow:3,calibrate:false}).project,before=JSON.stringify(project),analysis=analyzeProject(project);
 const groups=rackCableGroups(project,analysis,project.halls[0].id,{detail:true,limit:65536}).groups;
 expect(groups.length).toBeGreaterThan(3000);const directions=new Set<boolean>(),media=new Set<string>();
 let minRatio=Infinity,minJoin=1,minPostClearance=Infinity,minFloorClearance=Infinity;
 for(const group of groups){
  const points=group.points.map(three),path=rackPatchPath(points,group.leadGuides?.map(three)),curves=flatten(path).filter(c=>c.getLength()>1e-8);
  expect(path.getPoint(0).distanceTo(points[0])).toBeLessThan(1e-7);expect(path.getPoint(1).distanceTo(points.at(-1)!)).toBeLessThan(1e-7);
  expect(path.getTangent(0).dot(points[1].clone().sub(points[0]).normalize())).toBeGreaterThan(.9999);
  directions.add(points[4].y>=points[3].y);media.add(group.termination.attachment);
  const rack=project.equipment.find(e=>e.id===group.rackId)!,item=findCatalogItem(rack.catalogId)!,angle=rack.rotationDeg*Math.PI/180;
  for(const p of path.curves[0].getPoints(96)){
   const dx=p.x-rack.position.x,dy=-p.z-rack.position.y,x=Math.cos(angle)*dx+Math.sin(angle)*dy,depth=-Math.sin(angle)*dx+Math.cos(angle)*dy,height=p.y-(rack.elevation??0);
   minFloorClearance=Math.min(minFloorClearance,height-group.termination.radiusM);
   for(const sx of [-1,1])for(const sz of [-1,1]){
    const distance=Math.hypot(Math.max(0,Math.abs(x-sx*(item.dims.w/2-.018))-.012),Math.max(0,Math.abs(depth-sz*(item.dims.d/2-.02))-.0175),Math.max(0,.03-height,height-(item.dims.h-.03)));
    minPostClearance=Math.min(minPostClearance,distance-group.termination.radiusM);
   }
  }
  for(const [i,curve] of curves.entries()){
   if(i)minJoin=Math.min(minJoin,curves[i-1].getTangent(1).dot(curve.getTangent(0)));
   if(curve instanceof THREE.LineCurve3)continue;
   for(let j=1;j<100;j++)minRatio=Math.min(minRatio,curvatureRadius(curve,j/100)/group.termination.radiusM);
  }
 }
 // Geometric quality guard only: catalog manufacturer bend limits are not available.
 expect(minRatio).toBeGreaterThan(5);expect(minJoin).toBeGreaterThan(.9999);
 expect(minPostClearance).toBeGreaterThan(0);expect(minFloorClearance).toBeGreaterThan(0);
 expect(directions.size).toBe(2);expect([...media]).toContain('aoc');expect(media.has('direct-copper')).toBe(true);expect(media.has('rj45')).toBe(true);
 expect(JSON.stringify(project)).toBe(before);
});

it('puts enough actual tube rings into a small bend even next to a five-metre straight segment',()=>{
 const path=new THREE.CurvePath<THREE.Vector3>();
 path.add(new THREE.LineCurve3(new THREE.Vector3(0,0,0),new THREE.Vector3(5,0,0)));
 path.add(new THREE.QuadraticBezierCurve3(new THREE.Vector3(5,0,0),new THREE.Vector3(5.03,0,0),new THREE.Vector3(5.03,.03,0)));
 path.add(new THREE.LineCurve3(new THREE.Vector3(5.03,.03,0),new THREE.Vector3(5.03,2,0)));
 const mesh=cableTubeGeometry(path,.003),position=mesh.attributes.position,centers:THREE.Vector3[]=[];
 try{
  for(let ring=0;ring<=mesh.parameters.tubularSegments;ring++){
   const center=new THREE.Vector3();for(let j=0;j<8;j++)center.add(new THREE.Vector3().fromBufferAttribute(position,ring*9+j));center.multiplyScalar(1/8);centers.push(center);
   expect(center.distanceTo(mesh.parameters.path.getPointAt(ring/mesh.parameters.tubularSegments))).toBeLessThan(1e-6);
   for(let j=0;j<8;j++)expect(new THREE.Vector3().fromBufferAttribute(position,ring*9+j).distanceTo(center)).toBeCloseTo(.003,5);
  }
  expect(centers.filter(c=>c.x>5&&c.y>0&&c.y<.03).length).toBeGreaterThanOrEqual(8);
  const turn=mesh.tangents.slice(1).map((t,i)=>Math.acos(THREE.MathUtils.clamp(t.dot(mesh.tangents[i]),-1,1)));
  expect(Math.max(...turn)).toBeLessThan(Math.PI/12);
 }finally{mesh.dispose();}
});
