import * as THREE from 'three';
import {cableSweep,cableRadialSegments} from '../cableGeometry.ts';
import {cableJacketUV} from '../cableSurfaceUV.ts';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Geometry is engine-neutral: real openings and round profiles survive GLB export to Blender / Unreal.
 * Local coordinates: length on X, height on Y, width on Z. Tray base at Y=0.
 */
export interface IndustrialPart { material: 'tray' | 'fastener' | 'support'; geometry: THREE.BufferGeometry }
export interface TrayDimensions { length: number; width: number; height: number; rungOpenings?:readonly [number,number][]; railOpenings?:readonly [number,number][] }

/** Portable planar UVs at a fixed physical scale rather than stretching one texture over every part. */
export function metricSurfaceUV(geometry: THREE.BufferGeometry, repeatM = .12) {
  const position = geometry.attributes.position, normal = geometry.attributes.normal;
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const x = Math.abs(normal.getX(i)), y = Math.abs(normal.getY(i)), z = Math.abs(normal.getZ(i));
    uv[i * 2] = (x > y && x > z ? position.getZ(i) : position.getX(i)) / repeatM;
    uv[i * 2 + 1] = (y >= x && y > z ? position.getZ(i) : position.getY(i)) / repeatM;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

export function bevelBox(w: number, h: number, d: number, radius = .0015) {
  const r = Math.min(radius, w / 4, h / 4, d / 4);
  if (r < .001) return new THREE.BoxGeometry(w, h, d);
  return new RoundedBoxGeometry(w, h, d, 1, r);
}

/** Shared solid members for the renderer and the cable clearance test. */
export function ladderMembers({length,width,height,rungOpenings=[],railOpenings=[]}:TrayDimensions,detailed:boolean,
  box:(key:IndustrialPart['material'],w:number,h:number,d:number,x:number,y:number,z:number)=>void){
  const rail = Math.min(.012, width / 8, height / 3), rung = Math.min(.012, height / 3);
  // Folded C-channel side rails. There is deliberately no solid deck underneath the cables.
  for (const side of [-1, 1]) {
    const z = side * (width / 2 - rail / 2);
    // At a tee the lower flange continues as a support, but a full-height
    // channel across the branch would close the route.
    const section=(lo:number,hi:number)=>{
      if(hi-lo<1e-6)return;
      const mid=(lo+hi)/2;
      if(detailed){
        box('tray',hi-lo,height,.003,mid,height/2,side*(width/2-.0015));
        box('tray',hi-lo,rung,rail,mid,height-rung/2,z);
      }else box('tray',hi-lo,height,rail,mid,height/2,z);
    };
    let left=-length/2;
    for(const [lo,hi] of railOpenings){
      section(left,Math.min(lo,length/2));
      left=Math.max(left,hi);
    }
    section(left,length/2);
    if(detailed||railOpenings.length)box('tray',length,rung,rail,0,rung/2,z);
  }
  const rungCount = Math.max(2, Math.ceil(length / .25) + 1);
  for (let i = 0; i < rungCount; i++) {
    const x = -length / 2 + Math.min(.018, length / 4) + i * Math.max(0, length - .036) / (rungCount - 1);
    // A riser landing needs an open floor for the waterfall bend, rather than
    // terminating the cable through a rung. Side channels remain continuous.
    if(rungOpenings.some(([lo,hi])=>x+.0125>=lo&&x-.0125<=hi))continue;
    box('tray', Math.min(.025, length / 4), rung, width - rail * 2, x, rung / 2, 0);
  }
}

export function ladderTrayGeometry({ length, width, height, rungOpenings=[], railOpenings=[] }: TrayDimensions, detailed = true): IndustrialPart[] {
  if (![length, width, height].every(v => Number.isFinite(v) && v > 0)) return [];
  const buckets: Record<IndustrialPart['material'], THREE.BufferGeometry[]> = { tray: [], fastener: [], support: [] };
  const box = (key: IndustrialPart['material'], w: number, h: number, d: number, x: number, y: number, z: number) => {
    const g = detailed ? bevelBox(w, h, d, .001) : new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z); buckets[key].push(g);
  };
  ladderMembers({length,width,height,rungOpenings,railOpenings},detailed,box);
  if (detailed) {
    // Splice plates and hex fasteners every 2.4 m, including end connections.
    const sections = Math.max(1, Math.ceil(length / 2.4));
    for (let section = 0; section <= sections; section++) {
      const x = THREE.MathUtils.clamp(-length / 2 + section * length / sections, -length / 2 + .04, length / 2 - .04);
      if(railOpenings.some(([lo,hi])=>x+.055>=lo&&x-.055<=hi))continue;
      for (const side of [-1, 1]) {
        const z = side * (width / 2 + .0015);
        box('support', Math.min(.11, length * .4), height * .7, .003, x, height / 2, z);
        for (const dx of [-.025, .025]) {
          const bolt = new THREE.CylinderGeometry(.004, .004, .005, 6);
          bolt.rotateX(Math.PI / 2); bolt.translate(x + dx, height / 2, z + side * .003);
          buckets.fastener.push(bolt);
        }
      }
    }
  }
  return (Object.entries(buckets) as [IndustrialPart['material'], THREE.BufferGeometry[]][]).flatMap(([material, parts]) => {
    if (!parts.length) return [];
    const prepared = parts.map(g => g.index ? g.toNonIndexed() : g);
    const geometry = metricSurfaceUV(mergeGeometries(prepared, false)!);
    new Set([...parts, ...prepared]).forEach(g => g.dispose());
    geometry.userData = { asset: 'ladder-tray', component: material, units: 'm', openings: true };
    return [{ material, geometry }];
  });
}

/** Open vertical cable ladder: width X, height Y, depth Z, base at Y=0.
 * Side channels retain the planning envelope; sparse rear rungs leave the
 * cable route visible instead of representing its whole volume as solid metal. */
export function verticalCableLadderGeometry({width,height,depth,landing=false}:{width:number;height:number;depth:number;landing?:boolean},detailed=true):IndustrialPart[]{
  if(![width,height,depth].every(v=>Number.isFinite(v)&&v>0))return [];
  const pieces:THREE.BufferGeometry[]=[],wall=Math.min(.003,width/8,depth/8),fold=Math.min(.012,width/5),rung=Math.min(.012,height/4);
  const box=(w:number,h:number,d:number,x:number,y:number,z:number)=>{
    const g=detailed?bevelBox(w,h,d,.0007):new THREE.BoxGeometry(w,h,d);g.translate(x,y,z);pieces.push(g);
  };
  for(const side of [-1,1]){
    box(wall,height,depth,side*(width/2-wall/2),height/2,0);
    for(const face of [-1,1])box(fold,height,wall,side*(width/2-fold/2),height/2,face*(depth/2-wall/2));
  }
  const count=Math.max(2,Math.ceil(height/.25)+1);
  for(let i=landing?1:0;i<count;i++)box(width-2*wall,rung,wall,0,rung/2+i*(height-rung)/(count-1),depth/2-wall/2);
  const prepared=pieces.map(g=>g.index?g.toNonIndexed():g),geometry=metricSurfaceUV(mergeGeometries(prepared,false)!);
  new Set([...pieces,...prepared]).forEach(g=>g.dispose());
  geometry.userData={asset:'vertical-cable-ladder',units:'m',openings:true,representation:'generic-unrated-support'};
  return [{material:'tray',geometry}];
}

/** A fibre/power route is represented by several actual round jackets, not one emissive ribbon.
 * This is a representative bundle, never an exact cable-count or bend-radius compliance result.
 */
export function jacketBundleGeometry(path: THREE.Curve<THREE.Vector3>, radius: number, detailed = true) {
  const sweep=cableSweep(path,.08),steps=sweep.segments,radials=cableRadialSegments(detailed);path=sweep.curve;
  if (!detailed || radius < .006) {const r=Math.max(.002,radius);return cableJacketUV(new THREE.TubeGeometry(path,steps,r,radials,false),path,steps,radials,r);}
  const geometries: THREE.BufferGeometry[] = [];
  const frames = path.computeFrenetFrames(steps, false);
  for (let strand = 0; strand < 7; strand++) {
    const angle = (strand - 1) * Math.PI / 3, offset = strand === 0 ? 0 : radius * .6;
    const points = Array.from({ length: steps + 1 }, (_, i) => path.getPointAt(i / steps)
      .addScaledVector(frames.normals[i], Math.cos(angle) * offset)
      .addScaledVector(frames.binormals[i], Math.sin(angle) * offset));
    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    // Catmull-Rom control points are already distributed by curvature. Keep one
    // ring at every control point rather than redistributing them by arc length.
    class Strand extends THREE.Curve<THREE.Vector3>{
      constructor(){super();}
      override getPoint(t:number,target=new THREE.Vector3()){return curve.getPoint(t,target);}
      override getPointAt(t:number,target=new THREE.Vector3()){return this.getPoint(t,target);}
      override getTangentAt(t:number,target=new THREE.Vector3()){return curve.getTangent(t,target);}
    }
    const strandPath=new Strand(),r=radius*.28;
    geometries.push(cableJacketUV(new THREE.TubeGeometry(strandPath,steps,r,radials,false),strandPath,steps,radials,r));
  }
  const merged = mergeGeometries(geometries, false)!;
  geometries.forEach(g => g.dispose());
  merged.userData.representativeBundle = true;
  return merged;
}

/** A bounded sample of actual-size jackets, never swollen stand-ins for an
 * aggregate cable count. Caller metadata distinguishes sample/population. */
export function trayJacketSampleGeometry(path:THREE.Curve<THREE.Vector3>,radiusM:number,population:number,detailed=true,maxStrands?:number,radialSegments?:number){
  if(!Number.isFinite(radiusM)||radiusM<=0||!Number.isFinite(population)||population<1)throw new RangeError('Invalid tray jacket population');
  const limit=maxStrands!==undefined?Math.max(1,Math.floor(maxStrands)):detailed?32:8;
  const count=Math.max(1,Math.min(limit,Math.floor(population))),columns=Math.ceil(Math.sqrt(count)),rows=Math.ceil(count/columns),pitch=radiusM*2+.0005,sweep=cableSweep(path,.5),steps=sweep.segments,frames=sweep.curve.computeFrenetFrames(steps,false),radials=radialSegments??cableRadialSegments(detailed),geometries:THREE.BufferGeometry[]=[];
  for(let strand=0;strand<count;strand++){
    const x=(strand%columns-(columns-1)/2)*pitch,y=(Math.floor(strand/columns)-(rows-1)/2)*pitch;
    const points=Array.from({length:steps+1},(_,i)=>sweep.curve.getPointAt(i/steps).addScaledVector(frames.normals[i],x).addScaledVector(frames.binormals[i],y)),curve=new THREE.CatmullRomCurve3(points,false,'centripetal');
    class Strand extends THREE.Curve<THREE.Vector3>{constructor(){super();}override getPoint(t:number,target=new THREE.Vector3()){return curve.getPoint(t,target);}override getPointAt(t:number,target=new THREE.Vector3()){return this.getPoint(t,target);}override getTangentAt(t:number,target=new THREE.Vector3()){return curve.getTangent(t,target);}}
    const strandPath=new Strand();geometries.push(cableJacketUV(new THREE.TubeGeometry(strandPath,steps,radiusM,radials,false),strandPath,steps,radials,radiusM));
  }
  const geometry=mergeGeometries(geometries,false)!;geometries.forEach(g=>g.dispose());geometry.userData.aidcTraySample={representation:'sampled-jackets',population,sampled:count,radiusM};return geometry;
}
