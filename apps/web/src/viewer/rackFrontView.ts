import {frontVector,type EquipmentInstance,type Dims} from '@aidc/core';
/** Hall-local pose normal to the selected rack face, with foreground aisle obstructions clipped. */
export function rackFrontView(e:EquipmentInstance,dims:Dims,aspect:number,fovDeg=45,face:'front'|'rear'='front'){
 const half=Math.tan(fovDeg*Math.PI/360),distance=Math.max(dims.h*.58/half,dims.w*.62/(half*Math.max(.1,aspect)))+dims.d/2+.15;
 const f=frontVector(e.rotationDeg+(face==='rear'?180:0)),z=(e.elevation??0)+dims.h/2;
 // Leave the front service-loop envelope visible as well as the cabinet face.
 return {position:{x:e.position.x+f.x*distance,y:e.position.y+f.y*distance,z},target:{x:e.position.x,y:e.position.y,z},near:Math.max(.05,distance-dims.d/2-.6)};
}
