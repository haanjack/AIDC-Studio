export interface OrbitPoint {x:number;y:number;z:number}
/** Rotate the camera around its existing target; preserve orbit radius, altitude and target. */
export function orbitYawPosition(position:OrbitPoint,target:OrbitPoint,radians:number):OrbitPoint {
 const x=position.x-target.x,z=position.z-target.z,c=Math.cos(radians),s=Math.sin(radians);
 return {x:target.x+c*x+s*z,y:position.y,z:target.z-s*x+c*z};
}
