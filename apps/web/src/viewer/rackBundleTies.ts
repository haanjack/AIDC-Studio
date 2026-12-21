import * as T from 'three';
import {cableCapsulePoints,physicalRackCords} from './cableGeometry.ts';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {frontStrapGroup} from './rackServicePassages.ts';
import {metricSurfaceUV} from './assets/industrialGeometry.ts';

type Point=T.Vector3;
type Slice={x:number;y:number;r:number;key:string;bank:string};
type Axis='x'|'y';
type Station={axis:Axis;at:number;width:number;cuts:Slice[]};
const reserve=.00045,thickness=.0012;

// A tensioned wrap follows the convex envelope of all jackets through the
// width of the strap. Offset supporting lines leave the circular jackets
// inside the hole, even between vertices of the polygon.
function wrap(station:Station,cuts:Slice[]){
 const sides=20,angle=Math.PI*2/sides;
 const normals=Array.from({length:sides},(_,i)=>new T.Vector2(Math.cos(i*angle),Math.sin(i*angle)));
 const limits=normals.map(n=>Math.max(...cuts.map(p=>n.x*p.x+n.y*p.y+p.r))+reserve);
 const contour=(extra:number)=>normals.map((n,i)=>{
  const j=(i+1)%sides,m=normals[j],a=limits[i]+extra,b=limits[j]+extra;
  return new T.Vector2(a*m.y-b*n.y,b*n.x-a*m.x).multiplyScalar(1/Math.sin(angle));
 });
 const shape=new T.Shape(contour(thickness));
 shape.holes.push(new T.Path(contour(0).reverse()));
 const g=new T.ExtrudeGeometry(shape,{depth:station.width,bevelEnabled:false});
 g.translate(0,0,station.at-station.width/2);
 // Cross sections are expressed as (-depth,height) for X and (X,-depth)
 // for Y, where depth is the signed scene Z coordinate.
 if(station.axis==='x')g.rotateY(Math.PI/2);
 else g.rotateX(-Math.PI/2);
 metricSurfaceUV(g);
 return g;
}

function cut(station:Station,a:Point,b:Point,r:number,key:string,bank:string){
 const {axis,at,width}=station,delta=b[axis]-a[axis],half=width/2+r;
 if(Math.min(a[axis],b[axis])>at+half||Math.max(a[axis],b[axis])<at-half)return;
 let lo=0,hi=1;
 if(Math.abs(delta)>1e-10){
  const t=(at-a[axis])/delta,span=half/Math.abs(delta);
  lo=Math.max(0,t-span);hi=Math.min(1,t+span);
 }
 for(const t of [lo,hi]){
  const p=a.clone().lerp(b,t);
  station.cuts.push({x:axis==='x'?-p.z:p.x,y:axis==='x'?p.y:-p.z,r,key,bank});
 }
}

function* pieces(c:T.Curve<T.Vector3>):Generator<T.Curve<T.Vector3>>{
 if(c instanceof T.CurvePath){for(const piece of c.curves)yield* pieces(piece);}
 else yield c;
}

/** Soft straps across the gathered leads and around short groups of risers.
 * Read the full physical plan even when inspecting one port. Never wrap a
 * loose tail or route a strap through a passing lead. */
export function rackBundleTies(jackets:PhysicalRackJacket[],world:T.Matrix4,dims:{w:number;h:number;d:number},network:boolean){
 const inverse=world.clone().invert(),stations:Station[]=[];
 for(const side of [-1,1]){
  stations.push({axis:'x',at:side*(network ? .216 : dims.w/2-.091),width:.013,cuts:[]});
 }
 // Search either side of the nominal height when a tray branches here.
 for(let y=.29;y<dims.h-.11;y+=.135)for(const dy of [0,.019,-.019,.038,-.038]){
  stations.push({axis:'y',at:y+dy,width:.015,cuts:[]});
 }
 for(const {key,representative:j,path} of physicalRackCords(jackets).values()){
  const stem=j.frontRun?.stem??j.points[3];
  const p=stem?new T.Vector3(stem.x,stem.z,-stem.y).applyMatrix4(inverse):new T.Vector3();
  const isStem=(j.frontRun||j.serviceArcHandleM||j.fanFits)&&j.group.routing==="overhead";
  for(const piece of pieces(path)){
   const points=cableCapsulePoints(piece,.00012,.08).map(q=>q.applyMatrix4(inverse));
   for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    for(const station of stations){
     const {axis,at}=station;
     const span=station.width/2+j.radiusM+.00013;
     if(Math.min(a[axis],b[axis])>at+span||Math.max(a[axis],b[axis])<at-span)continue;
     let bank='';
     if(axis==='x'&&!j.localCord&&j.group.routing==='overhead'&&Math.max(a.z,b.z)<-dims.d/2+.106)
      bank=String(j.group.uStart)+'/'+j.group.fabricKey;
     if(axis==='y'&&isStem&&at>p.y+.018&&Math.hypot(a.x-p.x,a.z-p.z)<.00001&&Math.hypot(b.x-p.x,b.z-p.z)<.00001)
      bank=Math.sign(p.x)+'/'+(j.frontRun?'front':p.z>0?'rear-'+(j.rearBank??Math.floor(p.z/.042)):frontStrapGroup(-p.z,dims.d));
     if(axis==='y'&&j.localCord?.segments&&a.z<-.5&&Math.abs(a.x)>dims.w/2-.105&&
        Math.hypot(a.x-b.x,a.z-b.z)<1e-7&&Math.abs(a.y-b.y)>.0001)
      bank=Math.sign(a.x)+'/local';
     cut(station,a,b,j.radiusM+.00013,key,bank);
    }
   }
  }
 }
 const result:T.BufferGeometry[]=[],lastTie=new Map<string,number>();
 for(const station of stations){
  const groups=new Map<string,Slice[]>();
  for(const cut of station.cuts)if(cut.bank){
   const members=groups.get(cut.bank)??[];members.push(cut);groups.set(cut.bank,members);
  }
  for(const [bank,cuts] of groups){
   if(station.axis==='y'&&station.at-(lastTie.get(bank)??0)<.092)continue;
   if(new Set(cuts.map(p=>p.key)).size<3)continue;
   const minX=Math.min(...cuts.map(p=>p.x-p.r)),maxX=Math.max(...cuts.map(p=>p.x+p.r));
   const minY=Math.min(...cuts.map(p=>p.y-p.r)),maxY=Math.max(...cuts.map(p=>p.y+p.r));
   if(maxX-minX>(dims.w>1 ? .095 : .081)||maxY-minY>.055)continue;
   const margin=2*(reserve+thickness);
   if(station.cuts.some(p=>p.bank!==bank&&p.x+p.r>minX-margin&&p.x-p.r<maxX+margin&&p.y+p.r>minY-margin&&p.y-p.r<maxY+margin))continue;
   if(station.axis==='y')lastTie.set(bank,station.at);
   result.push(wrap(station,cuts).applyMatrix4(world));
  }
 }
 return result;
}
