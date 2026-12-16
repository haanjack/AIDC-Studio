import * as T from 'three';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';

// The inspection lights do not cast shadows. Approximate the loss of light
// behind the socket plane, and contact shading between parallel risers.
// Bake only an achromatic multiplier so the same mesh supports both palettes.
export function rackJacketShading(jackets:Iterable<PhysicalRackJacket>){
 const bins=new Map<string,PhysicalRackJacket[]>();
 const cell=(n:number)=>Math.floor(n/.02);
 const key=(id:string,x:number,y:number)=>id+'/'+x+'/'+y;
 for(const j of jackets){
  if(j.localCord||!j.points[4])continue;
  const p=j.frontRun?.stem??j.points[3],id=key(j.group.rackId,cell(p.x),cell(p.y)),list=bins.get(id)??[];
  list.push(j);bins.set(id,list);
 }
 return (geometry:T.BufferGeometry,j:PhysicalRackJacket)=>{
  const [port,exit,,,top]=j.points,stem=j.frontRun?.stem??j.points[3];
  const position=geometry.getAttribute('position'),normal=geometry.getAttribute('normal');
  const colors=new Uint8Array(3*position.count);
  const axis=new T.Vector2(exit.x-port.x,exit.y-port.y).normalize();
  const near:PhysicalRackJacket[]=[];
  if(!j.localCord&&top){
   for(let i=-1;i<=1;i++)for(let k=-1;k<=1;k++){
    const others=bins.get(key(j.group.rackId,cell(stem.x)+i,cell(stem.y)+k))??[];
    for(const other of others)if(other!==j){
     const p=other.frontRun?.stem??other.points[3];
     if(Math.hypot(p.x-stem.x,p.y-stem.y)<j.radiusM+other.radiusM*2.5)near.push(other);
    }
   }
  }
  for(let i=0;i<position.count;i++){
   const x=position.getX(i),y=-position.getZ(i),z=position.getY(i);
   const recess=(port.x-x)*axis.x+(port.y-y)*axis.y;
   const facing=Math.max(0,normal.getX(i)*axis.x-normal.getZ(i)*axis.y);
   const shade=T.MathUtils.smoothstep(recess,.003,.105)*(1-T.MathUtils.smoothstep(z,top?.z??z,(top?.z??z)+.05));
   let exposure=1-shade*(.82-.48*facing);
   if(near.length&&z>=stem.z-.001&&z<=top.z+.001){
    let visibility=1;
    for(const other of near){
     const p=other.frontRun?.stem??other.points[3];
     if(z<p.z||z>other.points[4].z+.001)continue;
     const d2=((x-p.x)**2+(y-p.y)**2)/other.radiusM**2;
     visibility=Math.min(visibility,.23+.77*T.MathUtils.smoothstep(d2,1,4.5));
    }
    exposure*=visibility;
   }
   const value=Math.round(255*exposure);
   colors[3*i]=colors[3*i+1]=colors[3*i+2]=value;
  }
  geometry.setAttribute('color',new T.Uint8BufferAttribute(colors,3,true));
  return geometry;
 };
}
