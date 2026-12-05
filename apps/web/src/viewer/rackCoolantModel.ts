import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {COOLANT_EXTERIOR,rackCoolantExterior,type CatalogItem,type RackDevice,type Vec3} from '@aidc/core';
import type {ModelPart} from './models.ts';
import {bevelBox,metricSurfaceUV} from './assets/industrialGeometry.ts';
import {industrialMaterial,RIBBED_HOSE_REPEAT_M} from './assets/surfaceMaps.ts';

type Exterior=ReturnType<typeof rackCoolantExterior>;
const three=(p:Vec3)=>new THREE.Vector3(p.x,p.z,-p.y);
export function coolantHoseCurve(hose:Exterior['hoses'][number]) {
  const [a,b,c,d]=hose.controls.map(three);
  return new THREE.CubicBezierCurve3(a,b,c,d);
}

/** Rack-local plumbing. An open upper collar allows the separately planned hall handoff. */
export function rackCoolantModel(item:CatalogItem,devices:readonly RackDevice[],lookup:(id:string)=>CatalogItem|undefined,detailed:boolean):ModelPart[] {
  const exterior=rackCoolantExterior(item,devices,lookup);
  if(!exterior.hoses.length)return [];
  const rackCdu = devices.find(device => device.slot.catalogId && lookup(device.slot.catalogId)?.meta?.rackVisual === 'in-rack-cdu');
  const buckets=new Map<string,THREE.BufferGeometry[]>();
  const add=(kind:string,g:THREE.BufferGeometry)=>{const list=buckets.get(kind)??[];list.push(g);buckets.set(kind,list);};
  const cylinder=(kind:string,radius:number,length:number,p:Vec3,n:Vec3,segments=16,open=false)=>{
    const g=new THREE.CylinderGeometry(radius,radius,length,detailed?segments:Math.min(8,segments),1,open);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),three(n).normalize()));g.translate(...three(p).toArray());add(kind,g);
  };
  const offset=(p:Vec3,n:Vec3,d:number):Vec3=>({x:p.x+n.x*d,y:p.y+n.y*d,z:p.z+n.z*d});
  const ring=(kind:string,radius:number,thickness:number,p:Vec3,n:Vec3)=>{
    const g=new THREE.TorusGeometry(radius,thickness,5,detailed?20:10);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),three(n).normalize()));g.translate(...three(p).toArray());add(kind,g);
  };
  const mate=(p:Vec3,n:Vec3,circuit:string)=>{
    cylinder('metal',.0095,.026,offset(p,n,.013),n);
    cylinder('metal',.0108,.008,offset(p,n,.016),n,6);
    ring(circuit,.0098,.0014,offset(p,n,.006),n);
    cylinder('boot',.0071,.018,offset(p,n,.033),n);
    for(const d of [.027,.031,.035,.039])ring('boot',.0072,.00065,offset(p,n,d),n);
  };
  for(const manifold of exterior.manifolds){
    const {x,topX,y,bottomM,topM,radiusM}=manifold,neckM=Math.max(bottomM,manifold.neckStartM);
    cylinder('metal',radiusM,neckM-bottomM,{x,y,z:(neckM+bottomM)/2},{x:0,y:0,z:1},20);
    if(topM-neckM>1e-6){
      const handle=Math.min(.03,(topM-neckM)/3);
      const neck=new THREE.CubicBezierCurve3(three({x,y,z:neckM}),three({x,y,z:neckM+handle}),three({x:topX,y,z:topM-handle}),three({x:topX,y,z:topM}));
      add('metal',new THREE.TubeGeometry(neck,24,radiusM,detailed?20:8,false));
    }
    for(const z of [bottomM,topM]){
      const capX=z===topM?topX:x;
      cylinder('metal',radiusM+.002,.010,{x:capX,y,z},{x:0,y:0,z:1},6,rackCdu ? z===bottomM : z===topM);
      ring(manifold.circuit,radiusM+.0005,.0013,{x:capX,y,z:z+(z===bottomM?.008:-.008)},{x:0,y:0,z:1});
    }
    for(const t of [.12,.5,.88]){
      const z=bottomM+(topM-bottomM)*t;
      ring('support',radiusM+.0015,.0025,{x,y,z},{x:0,y:0,z:1});
      const bracket=detailed?bevelBox(.030,.022,.060,.001):new THREE.BoxGeometry(.030,.022,.060);
      bracket.translate(x,z,-y+.040);add('support',bracket);
    }
    if(rackCdu){
      const side=manifold.side, portY=rackCdu.frontM-rackCdu.depthM-.009;
      const port={x:side*rackCdu.widthM*.34,y:portY,z:rackCdu.centerM-.014};
      const rear={x:0,y:-1,z:0};
      const end=offset(port,rear,.027);
      const start={x,y,z:bottomM-.004};
      const curve=new THREE.CubicBezierCurve3(three(start),three({...start,z:Math.max(.04,start.z-.038)}),
        three({...end,y:end.y-.087,z:end.z-.055}),three(end));
      const tube=new THREE.TubeGeometry(curve,32,.016,detailed?12:8,false);
      const uv=tube.getAttribute('uv');
      for(let i=0;i<uv.count;i++)uv.setX(i,uv.getX(i)*curve.getLength()/RIBBED_HOSE_REPEAT_M);
      add(`${manifold.circuit}-hose`,tube);
      mate(port,rear,manifold.circuit);
      cylinder('metal',.021,.018,offset(port,rear,.011),rear,10);
    }
  }
  for(const hose of exterior.hoses){
    const curve=coolantHoseCurve(hose),length=curve.getLength();
    const g=new THREE.TubeGeometry(curve,Math.min(96,Math.max(24,Math.ceil(length/.004))),hose.radiusM,detailed?12:6,false);
    const uv=g.getAttribute('uv');for(let i=0;i<uv.count;i++)uv.setX(i,uv.getX(i)*length/RIBBED_HOSE_REPEAT_M);
    add(rackCdu ? `${hose.circuit}-hose` : 'hose',g);mate(hose.server,hose.serverNormal,hose.circuit);mate(hose.tap,hose.tapNormal,hose.circuit);
    // The branch stem extends inward from the vertical manifold to this exact mating socket.
    cylinder('metal',.0068,.030,offset(hose.tap,hose.tapNormal,-.015),hose.tapNormal,12);
  }
  return [...buckets].map(([kind,geometries])=>{
    const prepared=geometries.map(g=>g.index?g.toNonIndexed():g),geometry=mergeGeometries(prepared,false)!;
    new Set([...prepared,...geometries]).forEach(g=>g.dispose());
    const isHose = kind.endsWith('hose');
    if(!isHose)metricSurfaceUV(geometry);
    geometry.userData={component:'coolant-'+kind,aidcCoolantExterior:{schema:exterior.schema,representation:exterior.representation,component:kind,...(isHose?{layout:exterior}:{})}};
    const rubber=isHose||kind==='boot',color=kind==='hose'?'#1b2023':kind==='supply-hose'?'#235a83':kind==='return-hose'?'#934638':kind==='boot'?'#161b1e':kind==='support'?'#333d43':kind==='supply'?'#427fa3':kind==='return'?'#a85c55':'#9da9ad';
    const material=detailed?industrialMaterial(isHose?'ribbed-rubber':rubber||kind==='support'?'powder':'brushed',color,rubber?0:kind==='metal'?.72:.18):new THREE.MeshStandardMaterial({color,roughness:rubber?.78:.4,metalness:rubber?0:.6});
    material.name='aidc-coolant-'+kind;
    return {geometry,material,tint:false,castShadow:true};
  });
}
