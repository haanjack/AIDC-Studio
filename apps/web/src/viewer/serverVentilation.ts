import * as THREE from 'three';
import {hybridGpuRegions,type RackDevice,type rackDevicePortPanel} from '@aidc/core';
export interface VentZone {x:number;z:number;widthM:number;heightM:number}
/** Broad ventilation fields, excluding service cassettes, labels, handles and coolant couplers. */
export function serverVentZones(device:RackDevice,panel:ReturnType<typeof rackDevicePortPanel>):VentZone[] {
  if(device.kind!=='server'||device.heightM<.10||panel.profile!=='layered-io')return [];
  if(panel.chassis==='hybrid-gpu/1'){
    const {gpuVents,nicField}=hybridGpuRegions(device,panel.chassisCooling);
    return [...gpuVents,...[-.34,-.177,0,.177,.34].map(x=>({x:device.widthM*x,z:nicField.z,widthM:device.widthM*.023,heightM:nicField.heightM*.68}))];
  }
  const reserved:VentZone[]=panel.ports.filter(p=>p.role==='scale-out').map(p=>({x:p.x,z:p.z-.005,widthM:.041,heightM:.058}));
  for(const role of ['frontend','storage','oob'] as const){
    const ports=panel.ports.filter(p=>p.role===role);if(!ports.length)continue;
    const left=Math.min(...ports.map(p=>p.x-p.widthM/2)),right=Math.max(...ports.map(p=>p.x+p.widthM/2)),bottom=Math.min(...ports.map(p=>p.z-p.heightM/2)),top=Math.max(...ports.map(p=>p.z+p.heightM/2));
    reserved.push({x:(left+right)/2,z:(bottom+top)/2,widthM:right-left+.022,heightM:top-bottom+.020});
  }
  for(const z of [-device.heightM*.08,-device.heightM*.30])reserved.push({x:device.widthM*.35,z,widthM:.080,heightM:.030});
  reserved.push({x:-device.widthM*.43,z:-device.heightM*.20,widthM:.022,heightM:.052});
  for(const x of [-device.widthM*.43,device.widthM*.43])reserved.push({x,z:device.heightM*.18,widthM:.022,heightM:.024});
  for(const band of panel.bands)reserved.push({x:-device.widthM*.39,z:band.z+(band.role==='scale-out'?.022:.016),widthM:device.widthM*.19,heightM:.010});
  const minX=-device.widthM/2+.044,maxX=device.widthM/2-.044,minZ=-device.heightM/2+.012,maxZ=device.heightM/2-.012;
  const columns=Math.max(1,Math.floor((maxX-minX)/.009)),rows=Math.max(1,Math.floor((maxZ-minZ)/.008)),dx=(maxX-minX)/columns,dz=(maxZ-minZ)/rows;
  const runs:{left:number;right:number;bottom:number;top:number}[]=[];
  for(let row=0;row<rows;row++){
    let start=-1;
    for(let col=0;col<=columns;col++){
      const x=minX+(col+.5)*dx,z=minZ+(row+.5)*dz;
      const free=col<columns&&!reserved.some(r=>Math.abs(x-r.x)<(r.widthM+dx)/2&&Math.abs(z-r.z)<(r.heightM+dz)/2);
      if(free&&start<0)start=col;
      if(!free&&start>=0){
        if(col-start>=2){const left=minX+start*dx,right=minX+col*dx,bottom=minZ+row*dz,old=runs.find(r=>Math.abs(r.left-left)<1e-6&&Math.abs(r.right-right)<1e-6&&Math.abs(r.top-bottom)<1e-6);if(old)old.top=bottom+dz;else runs.push({left,right,bottom,top:bottom+dz});}
        start=-1;
      }
    }
  }
  return runs.map(r=>({x:(r.left+r.right)/2,z:(r.bottom+r.top)/2,widthM:r.right-r.left-.0012,heightM:r.top-r.bottom-.0012}));
}
/** Shared analytic perforation: no downloaded textures, canvas or per-hole geometry.
 * Pixel derivatives fade fine holes into their average tone at distance to reduce moiré.
 */
export function perforatedVentMaterial(){
  const material=new THREE.MeshStandardMaterial({color:'#9da8b0',roughness:.58,metalness:.65,side:THREE.DoubleSide});
  material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 vVentCell;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvVentCell = uv;');
    shader.fragmentShader='varying vec2 vVentCell;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>',`#include <alphatest_fragment>
      vec2 ventCell = vec2(fract(vVentCell.x + mod(floor(vVentCell.y), 2.0) * 0.5), fract(vVentCell.y)) - 0.5;
      float ventRadius = length(ventCell);
      float ventPixel = max(fwidth(vVentCell.x), fwidth(vVentCell.y));
      float ventDetail = 1.0 - smoothstep(0.18, 0.6, ventPixel);
      float ventMetal = smoothstep(0.38 - ventPixel * 0.5, 0.38 + ventPixel * 0.5 + 0.001, ventRadius);
      if (ventDetail > 0.97 && ventMetal < 0.5) discard;
      diffuseColor.rgb *= mix(0.53, mix(0.22, 1.0, ventMetal), ventDetail);
    `);
  };
  material.customProgramCacheKey=()=> 'aidc-perforated-vent-v1';
  return material;
}
