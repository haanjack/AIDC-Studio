import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bevelBox, metricSurfaceUV } from './industrialGeometry.ts';
import { industrialMaterial } from './surfaceMaps.ts';

export const DIFFUSER_TILE_M=.032;
export const DIFFUSER_PRISM_PITCH_M=.004;
type Component='housing'|'diffuser'|'endcaps'|'fasteners';
export interface LuminairePart { component:Component; geometry:THREE.BufferGeometry; material:THREE.MeshStandardMaterial; castShadow:boolean }
let diffuserCache:{normal:THREE.Texture;roughness:THREE.Texture;emission:THREE.Texture}|undefined;

/** Original portable data maps: an eight-by-eight array of generic 4 mm diffuser cells. */
export function diffuserMaps() {
  if(diffuserCache)return diffuserCache;
  const resolution=128,normal=new Uint8Array(resolution*resolution*4),roughness=new Uint8Array(normal.length),emission=new Uint8Array(normal.length);
  for(let y=0;y<resolution;y++)for(let x=0;x<resolution;x++) {
    const px=(x+.5)/16,py=(y+.5)/16,facet=Math.sin(px*Math.PI*2)*Math.sin(py*Math.PI*2);
    const n=new THREE.Vector3(Math.cos(px*Math.PI*2)*.22,Math.cos(py*Math.PI*2)*.22,1).normalize(),i=(y*resolution+x)*4;
    normal.set([Math.round((n.x*.5+.5)*255),Math.round((n.y*.5+.5)*255),Math.round((n.z*.5+.5)*255),255],i);
    roughness.set([255,Math.round((.74+facet*.08)*255),255,255],i);
    const light=Math.round(233+facet*13);emission.set([light,light,light,255],i);
  }
  const texture=(data:Uint8Array,suffix:string,color=false)=>{
    let t:THREE.Texture;
    if(typeof document!=='undefined') {
      const canvas=document.createElement('canvas');canvas.width=canvas.height=resolution;
      canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data),resolution,resolution),0,0);t=new THREE.CanvasTexture(canvas);
    } else t=new THREE.DataTexture(data,resolution,resolution,THREE.RGBAFormat);
    t.name=`aidc-prismatic-diffuser-${suffix}`;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=color?THREE.SRGBColorSpace:THREE.NoColorSpace;
    t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;t.generateMipmaps=true;t.anisotropy=8;t.needsUpdate=true;return t;
  };
  diffuserCache={normal:texture(normal,'normal'),roughness:texture(roughness,'roughness'),emission:texture(emission,'emission',true)};
  return diffuserCache;
}

/** Generic unrated exterior. Length X, up Y, width Z; only the lower diffuser face emits light. */
export function linearLuminaireModel(length:number,detailed=true,width=.08,height=.05):LuminairePart[] {
  if(![length,width,height].every(Number.isFinite)||length<.05||width<.04||height<.025)throw new Error('Invalid linear luminaire dimensions');
  const buckets=new Map<Component,THREE.BufferGeometry[]>();
  const add=(role:Component,g:THREE.BufferGeometry)=>{const parts=buckets.get(role)??[];parts.push(g);buckets.set(role,parts);};
  const box=(role:Component,w:number,h:number,d:number,x:number,y:number,z:number)=>{
    const g=detailed?bevelBox(w,h,d,.0007):new THREE.BoxGeometry(w,h,d);g.translate(x,y,z);add(role,g);
  };
  const wall=.003,cap=Math.min(.008,length*.08),lip=.008;
  box('housing',length,wall,width,0,height/2-wall/2,0);
  for(const side of [-1,1]) {
    const recess=detailed?.0015:0;
    box('housing',length,height-wall,wall,0,-wall/2,side*(width/2-wall/2-recess));
    if(detailed)for(const y of [-.28,0,.28]){
      box('housing',length-2*cap,.002,recess,0,height*y,side*(width/2-recess/2));
    }
    box('housing',length,wall,lip,0,-height/2+wall/2,side*(width/2-lip/2));
    box('endcaps',cap,height,width,side*(length/2-cap/2),0,0);
  }
  const diffuser=new THREE.PlaneGeometry(length-2*cap,width-2*lip);diffuser.rotateX(Math.PI/2);diffuser.translate(0,-height/2+.0015,0);add('diffuser',diffuser);
  if(detailed) {
    const clips=Math.max(2,Math.ceil(length/1.2)+1);
    for(let i=0;i<clips;i++) {
      const x=-length/2+Math.min(.035,length*.2)+i*Math.max(0,length-Math.min(.07,length*.4))/(clips-1);
      box('endcaps',Math.min(.018,length*.15),.007,width-.01,x,height/2-.006,0);
      if(i>0&&i<clips-1)box('endcaps',.006,.001,width-2*lip,x,-height/2+.001,0);
      for(const side of [-1,1]) {
        box('endcaps',.012,height*.78,.0016,x,0,side*(width/2-.0008));
        const screw=new THREE.CylinderGeometry(.0014,.0014,.0014,8);screw.translate(x,-height/2+.001,side*(width/2-.004));add('fasteners',screw);
      }
    }
  }
  const maps=detailed?diffuserMaps():undefined;
  const surface=(kind:'brushed'|'powder',color:string,metalness:number)=>detailed?industrialMaterial(kind,color,metalness):new THREE.MeshStandardMaterial({color,metalness,roughness:.6});
  const materials:Record<Component,THREE.MeshStandardMaterial>={
    housing:surface('brushed','#9ca8af',.65),endcaps:surface('powder','#3d464d',.12),
    fasteners:surface('brushed','#b1b9bd',.8),
    diffuser:new THREE.MeshStandardMaterial({name:'aidc-linear-led-diffuser',color:'#cad3d9',roughness:.64,metalness:0,emissive:'#f1f5ff',emissiveIntensity:3.2,
      ...(maps?{normalMap:maps.normal,normalScale:new THREE.Vector2(.12,.12),roughnessMap:maps.roughness,emissiveMap:maps.emission}:{})}),
  };
  // Every caller owns its materials/geometries; shared deterministic data maps live for the app lifetime.
  if(!buckets.has('fasteners'))materials.fasteners.dispose();
  return [...buckets].map(([component,parts])=>{
    const expanded=parts.map(g=>g.index?g.toNonIndexed():g),geometry=mergeGeometries(expanded,false)!;
    new Set([...parts,...expanded]).forEach(g=>g.dispose());metricSurfaceUV(geometry,component==='diffuser'?DIFFUSER_TILE_M:.12);
    geometry.userData.aidcLuminaire={schema:'aidc.luminaire/1',representation:'generic-unrated-linear-led',component,nominal:{lengthM:length,widthM:width,heightM:height},
      ...(component==='diffuser'?{emittingFace:'down',prismPitchM:DIFFUSER_PRISM_PITCH_M,emissionStrength:3.2}:{})};
    return {component,geometry,material:materials[component],castShadow:component!=='diffuser'};
  });
}
