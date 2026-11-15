import {expect,it} from 'vitest';
import * as THREE from 'three';
import {analyzeProject,createReferenceProject,findCatalogItem,rackCableGroups} from '../../../packages/core/src/index.ts';
import {cableTubeGeometry,rackPatchPath} from '../../web/src/viewer/cableGeometry.ts';

const three=(p:{x:number;y:number;z:number})=>new THREE.Vector3(p.x,p.z,-p.y);
const flatten=(c:THREE.Curve<THREE.Vector3>):THREE.Curve<THREE.Vector3>[]=>c instanceof THREE.CurvePath?c.curves.flatMap(flatten):[c];
function curvatureRadius(c:THREE.Curve<THREE.Vector3>,t:number){
 const e=1e-5,a=c.getPoint(t-e),b=c.getPoint(t),d=c.getPoint(t+e);
 const first=d.clone().sub(a).multiplyScalar(.5/e),second=d.clone().add(a).addScaledVector(b,-2).multiplyScalar(1/e**2);
 const cross=first.clone().cross(second).length();return cross<1e-9?Infinity:first.length()**3/cross;
}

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
