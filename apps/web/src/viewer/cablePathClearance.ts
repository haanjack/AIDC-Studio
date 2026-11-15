import * as T from 'three';
/** Distance of finite segments, including parallel and zero-length inputs. */
export function cableSegmentDistanceSquared(a:T.Vector3,b:T.Vector3,c:T.Vector3,d:T.Vector3){
 const ux=b.x-a.x,uy=b.y-a.y,uz=b.z-a.z,vx=d.x-c.x,vy=d.y-c.y,vz=d.z-c.z,wx=a.x-c.x,wy=a.y-c.y,wz=a.z-c.z;
 const aa=ux*ux+uy*uy+uz*uz,bb=ux*vx+uy*vy+uz*vz,cc=vx*vx+vy*vy+vz*vz,dd=ux*wx+uy*wy+uz*wz,ee=vx*wx+vy*wy+vz*wz,den=aa*cc-bb*bb;
 let s=den>Number.EPSILON*aa*cc?T.MathUtils.clamp((bb*ee-cc*dd)/den,0,1):0,t=cc>0?(bb*s+ee)/cc:0;
 if(t<0){t=0;s=aa>0?T.MathUtils.clamp(-dd/aa,0,1):0;}
 else if(t>1){t=1;s=aa>0?T.MathUtils.clamp((bb-dd)/aa,0,1):0;}
 else if(cc===0)s=aa>0?T.MathUtils.clamp(-dd/aa,0,1):0;
 const x=wx+ux*s-vx*t,y=wy+uy*s-vy*t,z=wz+uz*s-vz*t;
 return {s,t,distanceSquared:x*x+y*y+z*z};
}
