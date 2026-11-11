import * as THREE from 'three';
/** Metal face plate with actual through-holes; a socket is never painted over a closed chassis wall. */
export function rackFrontPanelGeometry(widthM:number,heightM:number,ports:{x:number;z:number;widthM:number;heightM:number}[]){
 const shape=new THREE.Shape();shape.moveTo(-widthM/2,-heightM/2);shape.lineTo(widthM/2,-heightM/2);shape.lineTo(widthM/2,heightM/2);shape.lineTo(-widthM/2,heightM/2);shape.closePath();
 const holes=new Set<string>();
 for(const port of ports){
  const key=JSON.stringify([port.x,port.z,port.widthM,port.heightM]);if(holes.has(key))continue;holes.add(key);
  const x=port.x,y=port.z,hw=port.widthM/2,hh=port.heightM/2,hole=new THREE.Path();
  hole.moveTo(x-hw,y-hh);hole.lineTo(x-hw,y+hh);hole.lineTo(x+hw,y+hh);hole.lineTo(x+hw,y-hh);hole.closePath();shape.holes.push(hole);
 }
 const geometry=new THREE.ExtrudeGeometry(shape,{depth:.002,bevelEnabled:false,steps:1});geometry.setIndex(Array.from({length:geometry.attributes.position.count},(_,i)=>i));geometry.userData.kind='device-io-panel';return geometry;
}
