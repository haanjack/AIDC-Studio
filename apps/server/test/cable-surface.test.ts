import {expect,it} from 'vitest';
import * as T from 'three';
import {cableSweep,cableTubeGeometry} from '../../web/src/viewer/cableGeometry.ts';
import {CABLE_JACKET_TILE_M} from '../../web/src/viewer/cableSurfaceUV.ts';
import {surfaceMaps,cableJacketMaterial} from '../../web/src/viewer/assets/surfaceMaps.ts';
import {cablePlugGeometry} from '../../web/src/viewer/cablePlugGeometry.ts';

it('keeps the complete tube geometry while mapping equal physical distances to equal UV distances',()=>{
  for(const length of [.048,.096])for(const radius of [.0022,.0045]) {
    const path=new T.LineCurve3(new T.Vector3(),new T.Vector3(length,0,0)),sweep=cableSweep(path),raw=new T.TubeGeometry(sweep.curve,sweep.segments,radius,8,false),mapped=cableTubeGeometry(path,radius);
    try{for(const attribute of ['position','normal'])expect(mapped.attributes[attribute].array).toEqual(raw.attributes[attribute].array);expect(mapped.index!.array).toEqual(raw.index!.array);
      const uv=mapped.attributes.uv;expect(uv.getX(0)).toBe(0);expect(uv.getX(9)).toBeCloseTo(length/CABLE_JACKET_TILE_M,6);expect(uv.getY(8)).toBe(Math.round(2*Math.PI*radius/CABLE_JACKET_TILE_M));
    }finally{raw.dispose();mapped.dispose();}
  }
});

it('retains intrinsic surface scale through curved sampling, rotation and translation with a closed texture seam',()=>{
  const points=[new T.Vector3(),new T.Vector3(.07,.023,.012),new T.Vector3(.025,.071,.046),new T.Vector3(.09,.083,.061)],path=new T.CubicBezierCurve3(...points as [T.Vector3,T.Vector3,T.Vector3,T.Vector3]),matrix=new T.Matrix4().makeRotationY(Math.PI/2).setPosition(7.31,1.62,-4.11),moved=new T.CubicBezierCurve3(...points.map(p=>p.clone().applyMatrix4(matrix)) as [T.Vector3,T.Vector3,T.Vector3,T.Vector3]),a=cableTubeGeometry(path,.003),b=cableTubeGeometry(moved,.003);
  try{expect(a.attributes.uv.count).toBe(b.attributes.uv.count);for(let i=0;i<a.attributes.uv.count;i++)for(const component of ['getX','getY'] as const)expect(a.attributes.uv[component](i)).toBeCloseTo(b.attributes.uv[component](i),5);
    for(let i=0;i<a.attributes.uv.count;i+=9){expect(a.attributes.uv.getX(i)).toBe(a.attributes.uv.getX(i+8));expect(Number.isInteger(a.attributes.uv.getY(i+8))).toBe(true);}
    const measured=a.attributes.uv.getX(a.attributes.uv.count-1)*CABLE_JACKET_TILE_M;expect(measured/path.getLength()).toBeGreaterThan(.99);expect(measured/path.getLength()).toBeLessThanOrEqual(1.00001);
  }finally{a.dispose();b.dispose();}
});

it('gives moulded boots local metric coordinates before world placement',()=>{
  const termination={form:'qsfp' as const,attachment:'aoc' as const,fibre:'none' as const,exitM:.064,radiusM:.0022,logicalLanes:1,basis:'generic' as const},make=(rotationDeg:number)=>cablePlugGeometry({socketPoint:{x:9.2,y:2.1,z:1.7},rotationDeg,termination}),a=make(0),b=make(90);
  try{expect(a.boot[0].attributes.uv.array).toEqual(b.boot[0].attributes.uv.array);expect(Math.max(...a.boot[0].attributes.uv.array.map(Math.abs))).toBeGreaterThan(1);}finally{for(const p of [a,b])Object.values(p).flat().forEach(g=>g.dispose());}
});

function metrics(size:512|1024){
  const maps=surfaceMaps('cable-jacket',size),normal=(maps.normal.image as {data:Uint8Array}).data,roughness=(maps.roughness.image as {data:Uint8Array}).data;let energy=0,xEnergy=0,yEnergy=0,seamX=0,seamY=0,min=255,max=0;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){const i=(y*size+x)*4,nx=(normal[i]-127.5)/127.5,ny=(normal[i+1]-127.5)/127.5;energy+=nx*nx+ny*ny;min=Math.min(min,roughness[i+1]);max=Math.max(max,roughness[i+1]);xEnergy+=(roughness[i+1]-roughness[(y*size+(x+1)%size)*4+1])**2;yEnergy+=(roughness[i+1]-roughness[(((y+1)%size)*size+x)*4+1])**2;if(x===0)seamX+=(roughness[i+1]-roughness[(y*size+size-1)*4+1])**2;if(y===0)seamY+=(roughness[i+1]-roughness[((size-1)*size+x)*4+1])**2;if(roughness[i]!==255||roughness[i+2]!==255||normal[i+2]<=250)throw new Error('Invalid packed ORM or shallow normal');}
  return{maps,min,max,slope:Math.sqrt(energy/(size*size)),seamX:seamX*size/xEnergy,seamY:seamY*size/yEnergy};
}
it.each([512,1024] as const)('uses a shallow repeating non-metal finish without a hard seam at %i pixels',size=>{
  const m=metrics(size);expect(m.min/255).toBeGreaterThan(.5);expect(m.max/255).toBeLessThan(.85);expect(m.max-m.min).toBeGreaterThan(10);expect(m.slope).toBeGreaterThan(.005);expect(m.slope).toBeLessThan(.08);expect(m.seamX).toBeLessThan(2.5);expect(m.seamY).toBeLessThan(2.5);expect(m.maps.normal.colorSpace).toBe(T.NoColorSpace);
});
it('keeps normal strength consistent across texture resolutions',()=>{const low=metrics(512),high=metrics(1024);expect(low.slope/high.slope).toBeGreaterThan(.85);expect(low.slope/high.slope).toBeLessThan(1.15);});

it('shares maps across role colours, retaining lit opaque physical jackets and optional selection emphasis',()=>{
  const a=cableJacketMaterial('#29b6ff'),b=cableJacketMaterial('#c49aff'),selected=cableJacketMaterial('#29b6ff',true);
  try{expect(a.color.getHexString()).toBe('29b6ff');expect(b.color.getHexString()).toBe('c49aff');expect(a.normalMap).toBe(b.normalMap);expect(a.roughnessMap).toBe(b.roughnessMap);expect(a.roughnessMap).toBe(a.metalnessMap);expect(a.metalness).toBe(0);expect(a.emissive.getHex()).toBe(0);expect(a.emissiveIntensity).toBe(0);expect(a.transparent).toBe(false);expect(a.opacity).toBe(1);expect(selected.emissiveIntensity).toBe(.08);expect(a.userData.aidcCableSurface.geometryDisplacement).toBe(false);}finally{[a,b,selected].forEach(m=>m.dispose());}
});
