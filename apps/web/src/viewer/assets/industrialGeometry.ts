import * as THREE from 'three';
import {TRAY_STRAND_LIMIT,trayStrandOffset,rackEntryLayout,trayBundleEnvelope} from '../trayPacking.ts';
import {cableSweep,cableRadialSegments} from '../cableGeometry.ts';
import {cableJacketUV} from '../cableSurfaceUV.ts';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Geometry is engine-neutral: real openings and round profiles survive GLB export to Blender / Unreal.
 * Local coordinates: length on X, height on Y, width on Z. Tray base at Y=0.
 */
export interface IndustrialPart { material: 'tray' | 'fastener' | 'support'; geometry: THREE.BufferGeometry }
export interface TrayDimensions { length: number; width: number; height: number; throats?:readonly [number,number][]; rungOpenings?:readonly [number,number][]; railOpenings?:readonly [number,number,number?][] }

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

// Interleave bearing stations on the same grid as the structural rungs.
export function trayStations(length:number){
  const n=Math.max(1,Math.ceil(length/.25))*2;
  const span=Math.max(0,length-.036);
  return Array.from({length:span?n+1:1},(_,i)=>({x:span*(i/n-.5),primary:i%2===0}));
}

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
    for(const [lo,hi,openSide] of railOpenings){
      if(openSide && openSide!==side)continue;
      section(left,Math.min(lo,length/2));
      left=Math.max(left,hi);
    }
    section(left,length/2);
    if(detailed||railOpenings.length)box('tray',length,rung,rail,0,rung/2,z);
  }
  for (const {x,primary} of trayStations(length)) {
    if(!primary)continue;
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
export function verticalCableLadderGeometry({width,height,depth,landing=false,sideExit=false}:{width:number;height:number;depth:number;landing?:boolean;sideExit?:boolean},detailed=true):IndustrialPart[]{
  if(![width,height,depth].every(v=>Number.isFinite(v)&&v>0))return [];
  const pieces:THREE.BufferGeometry[]=[],wall=Math.min(.003,width/8,depth/8),fold=Math.min(.012,width/5),rung=Math.min(.012,height/4);
  const box=(w:number,h:number,d:number,x:number,y:number,z:number)=>{
    const g=detailed?bevelBox(w,h,d,.0007):new THREE.BoxGeometry(w,h,d);g.translate(x,y,z);pieces.push(g);
  };
  for(const side of [-1,1]){
    // At a right-angle upper landing retain both folded corner posts
    // and leave a side exit for the bend into the transverse tray.
    const cut=sideExit?Math.min(.10,height/3):0;
    box(wall,height-cut,depth,side*(width/2-wall/2),(height-cut)/2,0);
    if(cut)for(const face of [-1,1])box(wall,cut,fold,side*(width/2-wall/2),height-cut/2,face*(depth/2-fold/2));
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

type RackEntry={heights:number[];rotationDeg:number};

/** Continue a sampled strand down the side manager to a real lead height.
 * With a capped sample, cover the full height range, including both ends. */
function extendRiser(points:THREE.Vector3[],height:number,center:THREE.Vector3){
  const top=points[0],rise=top.y-height;
  if(rise<.0001)return;
  const blend=Math.min(.15,rise);
  const lower=center.clone().setY(height);
  const start=top.clone().setY(height+blend);
  const lead=new THREE.CubicBezierCurve3(lower,lower.clone().setY(height+blend*.42),
    start.clone().setY(height+blend*.58),start);
  const extra=lead.getPoints(6);
  if(rise<=blend)extra.pop();
  points.unshift(...extra);
}

// Lay out side-by-side rows in the roof slot instead of squeezing a
// circular sample until jackets overlap. Work in the sweep's first frame
// so a rotated cabinet has the same packing and strand order.
function entryOffsets(offsets:THREE.Vector2[],radius:number,width:THREE.Vector2){
  const depth=new THREE.Vector2(-width.y,width.x);
  const {half,pitch,columns,rows}=rackEntryLayout(radius,offsets.length);
  if(offsets.every(p=>Math.abs(p.dot(width))<=half))return offsets;
  const ordered=offsets.map((p,i)=>({i,x:p.dot(width),y:p.dot(depth)})).sort((a,b)=>a.y-b.y);
  const packed:THREE.Vector2[]=[];
  for(let row=0;row<rows;row++){
    const slots=ordered.slice(row*columns,(row+1)*columns).sort((a,b)=>a.x-b.x);
    slots.forEach(({i},col)=>{
      packed[i]=width.clone().multiplyScalar((col-(slots.length-1)/2)*pitch)
        .addScaledVector(depth,(row-(rows-1)/2)*pitch);
    });
  }
  // Remove inversions between adjacent rows before reshaping the section.
  for(let pass=0;pass<12;pass++){
    let changed=false;
    for(let i=1;i<packed.length;i++)for(let j=0;j<i;j++){
      const a=packed[i],b=packed[j],u=offsets[i],v=offsets[j];
      if((a.x-b.x)*(u.x-v.x)+(a.y-b.y)*(u.y-v.y)>=-1e-12)continue;
      packed[i]=b;packed[j]=a;changed=true;
    }
    if(!changed)break;
  }
  return packed;
}

/** A bounded sample of actual-size jackets, never swollen stand-ins for an
 * aggregate cable count. Caller metadata distinguishes sample/population. */
export function trayJacketSampleGeometry(path:THREE.Curve<THREE.Vector3>,radiusM:number,population:number,detailed=true,maxStrands?:number,radialSegments?:number,entry?:RackEntry){
  if(!Number.isFinite(radiusM)||radiusM<=0||!Number.isFinite(population)||population<1)throw new RangeError('Invalid tray jacket population');
  const limit=maxStrands!==undefined?Math.max(1,Math.floor(maxStrands)):detailed?32:8;
  const count=Math.max(1,Math.min(TRAY_STRAND_LIMIT,limit,Math.floor(population)));
  const radials=radialSegments??cableRadialSegments(detailed);
  const geometries=trayStrandPoints(path,radiusM,count,entry).map(points=>strandTube(points,radiusM,radials));
  const geometry=mergeGeometries(geometries,false)!;geometries.forEach(g=>g.dispose());geometry.userData.aidcTraySample={representation:'sampled-jackets',population,sampled:count,radiusM};return geometry;
}

export function strandTube(points:THREE.Vector3[],radiusM:number,radials:number){
    const curve=new THREE.CatmullRomCurve3(points,false,'centripetal');
    class Strand extends THREE.Curve<THREE.Vector3>{constructor(){super();}override getPoint(t:number,target=new THREE.Vector3()){return curve.getPoint(t,target);}override getPointAt(t:number,target=new THREE.Vector3()){return this.getPoint(t,target);}override getTangentAt(t:number,target=new THREE.Vector3()){return curve.getTangent(t,target);}}
    const strandPath=new Strand(),rings=points.length-1;
    return cableJacketUV(new THREE.TubeGeometry(strandPath,rings,radiusM,radials,false),strandPath,rings,radials,radiusM);
}

/** Use the very same transported frame as the tray sweep, including at
 * the remote end after all its bends. */
export function trayEndSlots(path:THREE.Curve<THREE.Vector3>,radius:number,count:number){
 const sample=path instanceof DressedTrayPath?path.sample:undefined;
 if(sample?.radiusM===radius&&sample.strands.length===count){
  return [0,-1].map(i=>sample.strands.map(points=>points.at(i)!.clone()));
 }
 const {curve,segments}=cableSweep(path,.5),frames=curve.computeFrenetFrames(segments,false);
 return [0,segments].map(i=>{
  const center=curve.getPointAt(i/segments);
  return Array.from({length:count},(_,j)=>{
   const {x,y}=trayStrandOffset(j,radius);
   return center.clone().addScaledVector(frames.normals[i],x).addScaledVector(frames.binormals[i],y);
  });
 });
}

// Share the separated sample with viewer and export. End rings are fixed.
export class DressedTrayPath extends THREE.CurvePath<THREE.Vector3>{
  sample?:{radiusM:number;strands:THREE.Vector3[][]};
}
export function trayStrandPoints(path:THREE.Curve<THREE.Vector3>,radiusM:number,count:number,entry?:RackEntry,continuous=false){
  if(!entry&&path instanceof DressedTrayPath&&path.sample?.radiusM===radiusM&&path.sample.strands.length===count)return path.sample.strands;
  const sweep=cableSweep(path,continuous?.018:path instanceof DressedTrayPath?.032:.5),steps=sweep.segments,frames=sweep.curve.computeFrenetFrames(steps,false);
  const strands:THREE.Vector3[][]=[];
  const centers=Array.from({length:steps+1},(_,i)=>sweep.curve.getPointAt(i/steps));
  const offsets=Array.from({length:count},(_,i)=>{
    const {x,y}=trayStrandOffset(i,radiusM);
    return new THREE.Vector2(x,y);
  });
  const angle=(entry?.rotationDeg??0)*Math.PI/180;
  const axis=new THREE.Vector3(Math.cos(angle),0,-Math.sin(angle));
  const width=new THREE.Vector2(frames.normals[0].dot(axis),frames.binormals[0].dot(axis));
  const packed=entry?entryOffsets(offsets,radiusM,width):offsets;
  // Keep the narrow profile across the slot throughout the turn. Recover
  // the round section only after clearing the sheet, on the level run.
  const across:number[]=[],depth:number[]=[];
  const spread=trayBundleEnvelope(radiusM,count)-radiusM;
  if(packed!==offsets){
    let afterTurn=0;
    for(let i=0;i<=steps;i++){
      const tangent=frames.tangents[i];
      if(i&&(afterTurn>0||Math.abs(tangent.y)<.001))afterTurn+=centers[i].distanceTo(centers[i-1]);
      across.push(THREE.MathUtils.smoothstep(afterTurn,.01,.25));
      depth.push(afterTurn>0?1:1-Math.abs(tangent.y));
    }
  }
  for(let strand=0;strand<count;strand++){
    const delta=offsets[strand].clone().sub(packed[strand]),lateral=width.dot(delta);
    const points=centers.map((p,i)=>{
      const {x,y}=packed[strand];
      if(packed===offsets)return p.clone().addScaledVector(frames.normals[i],x).addScaledVector(frames.binormals[i],y);
      const u=continuous?THREE.MathUtils.smoothstep(depth[i],0,1):depth[i];
      // Widen the section as a whole. Moving individual columns at
      // different rates folds adjacent rows over each other at the lip.
      const v=continuous?0:lateral*(across[i]-u);
      const a=x+u*delta.x+v*width.x,b=y+u*delta.y+v*width.y;
      // During the change of section a corner of a row can otherwise
      // protrude through the circular strap on the supported run.
      const length=Math.hypot(a,b);
      const scale=!continuous&&length>spread?1-u*(1-spread/length):1;
      return p.clone().addScaledVector(frames.normals[i],a*scale).addScaledVector(frames.binormals[i],b*scale);
    });
    if(entry){
      const index=count===1?0:Math.round(strand*(entry.heights.length-1)/(count-1));
      extendRiser(points,entry.heights[index],centers[0]);
    }
    strands.push(points);
  }
  return strands;
}
