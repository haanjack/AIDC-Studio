import * as T from 'three';
import {cableCapsulePoints,physicalRackCords} from './cableGeometry.ts';
import type {CableObstacles} from './cableObstacles.ts';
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
  const isStem=(j.frontRun||j.serviceArcHandleM||j.group.termination.sideExitM||j.fanFits)&&j.group.routing==="overhead";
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

export type TrayDrop={stations?:T.CurvePath<Point>;rackId:string;path:T.CurvePath<Point>;radius:number;count:number};

type BranchFrame={origin:Point;matrix:T.Matrix4;key:string};
type DropStation=Station & {branch?:BranchFrame};

// Local Y follows the arm. Leave both ends free for the bends, and
// nominate a station only once for the parallel jackets in a bundle.
function addBranchStations(stations:DropStation[],curve:T.Curve<Point>,key:string){
 const length=curve.getLength();
 if(length<.10)return;
 // The upper part of the curved lift converges into a shared stem.
 // Space ties along the separated lower arms, clear of that junction.
 const span=curve instanceof T.CubicBezierCurve3 ? .75 : 1;
 const n=Math.max(1,Math.round(length/.15));
 for(let j=0;j<n;j++){
  const t=(j*span+.5)/n,dir=curve.getTangentAt(t);
  if(Math.abs(dir.y)>.992)continue;
  const origin=curve.getPointAt(t);
  if(stations.some(s=>s.branch&&origin.distanceToSquared(s.branch.origin)<.08**2))continue;
  const rotation=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),dir);
  const matrix=new T.Matrix4().makeRotationFromQuaternion(rotation).setPosition(origin);
  stations.push({axis:'y',at:0,width:.016,cuts:[],branch:{origin,matrix,key}});
 }
}

/** Wrap the common descent below each tray guide. Split branches get their
 * own bands. Test the swept section across the full width of each band,
 * including passing leads and the sampled radius of overview bundles. */
export function trayDropTies(drops:TrayDrop[],obstacles:CableObstacles){
 const racks=new Map<string,TrayDrop[]>(),result:T.BufferGeometry[]=[];
 for(const drop of drops){
  const group=racks.get(drop.rackId)??[];
  group.push(drop);racks.set(drop.rackId,group);
 }
 for(const [rackId,group] of racks){
  const roof=obstacles.roofSkins.get(rackId)??obstacles.roofs.get(rackId);
  if(roof===undefined)continue;
  const top=Math.max(...group.map(d=>d.path.getPoint(1).y));
  const stations:DropStation[]=[];
  const chords:{a:Point;b:Point;r:number;key:string}[]=[];
  for(let y=top-.055;y>roof+.026;y-=.14)stations.push({axis:'y',at:y,width:.016,cuts:[]});
  for(const [i,drop] of group.entries()){
   const r=drop.radius+.00025,key=String(i);
   if(drop.stations)for(const curve of pieces(drop.stations))if(curve.getLength()>.10&&curve.getPoint(0).y>roof)addBranchStations(stations,curve,key);
   for(const curve of pieces(drop.path)){
    if(Math.min(curve.getPoint(0).y,curve.getPoint(1).y)>roof&&
      (curve instanceof T.LineCurve3||curve.getLength()>.18)){
     addBranchStations(stations,curve,key);
    }
    const points=cableCapsulePoints(curve,.0002,.05);
    for(let j=1;j<points.length;j++){
     const a=points[j-1],b=points[j];
     if(Math.max(a.y,b.y)+drop.radius<roof)continue;
     chords.push({a,b,r,key});
    }
   }
  }
  // Crowded guides can force the real bundle off the planned centreline.
  // Probe straight sections of the final jacket paths as backup seats.
  const nominal=stations.length;
  if(group.length>=32){
   for(let i=0;i<group.length;i+=24){
    const path=group[i].path;
    for(const t of [.32,.5,.68]){
     const a=path.getPointAt(t-.05),b=path.getPointAt(t+.05);
     const origin=path.getPointAt(t),dir=b.clone().sub(a).normalize();
     if(origin.y<roof+.045||origin.y>top-.038||Math.abs(dir.y)>.99)continue;
     if(stations.slice(nominal).some(s=>s.branch&&origin.distanceToSquared(s.branch.origin)<.06**2))continue;
     const rotation=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),dir);
     const matrix=new T.Matrix4().makeRotationFromQuaternion(rotation).setPosition(origin);
     stations.push({axis:'y',at:0,width:.014,cuts:[],branch:{origin,matrix,key:String(i)}});
    }
   }
  }
  const placed:T.Box3[]=[];
  for(const [index,station] of stations.entries()){
   const frame=station.branch?.matrix,inverse=frame?.clone().invert();
   for(const {a,b,r,key} of chords){
    // Include the whole dense section plus a 50 mm approach chord.
    if(station.branch&&a.distanceToSquared(station.branch.origin)>(.31+r)**2)continue;
    const p=inverse?a.clone().applyMatrix4(inverse):a,q=inverse?b.clone().applyMatrix4(inverse):b;
    const parallel=Math.hypot(p.x-q.x,p.z-q.z)<Math.abs(p.y-q.y)*(index>=nominal ? .7 : frame ? .38 : .065);
    cut(station,p,q,r,key,parallel?'aligned':'turn');
   }
   const sections=new Map<string,Slice[]>();
   for(const slice of station.cuts){
    const cuts=sections.get(slice.key)??[];
    cuts.push(slice);sections.set(slice.key,cuts);
   }
   // Join overlapping sections before wrapping so that adjacent fabrics
   // cannot receive intersecting straps at the same height.
   const clusters:{box:T.Box2;cuts:Slice[];count:number}[]=[];
   for(const [key,cuts] of sections){
    const box=new T.Box2();
    for(const p of cuts){
     box.expandByPoint(new T.Vector2(p.x-p.r,p.y-p.r));
     box.expandByPoint(new T.Vector2(p.x+p.r,p.y+p.r));
    }
    box.expandByScalar(.003);
    let count=group[Number(key)].count;
    for(let i=0;i<clusters.length;){
     const other=clusters[i];
     if(!box.intersectsBox(other.box)){i++;continue;}
     box.union(other.box);cuts.push(...other.cuts);count+=other.count;
     clusters.splice(i,1);i=0;
    }
    clusters.push({box,cuts,count});
   }
   for(const {box,cuts,count} of clusters){
    if(count<2)continue;
    // The wrap encloses every slice across its full width. For a dense
    // branch allow shallow divergence, never a transverse crossing.
    if(cuts.some(c=>c.bank==='turn'))continue;
    if(station.branch&&!cuts.some(c=>c.key===station.branch?.key))continue;
    const size=box.getSize(new T.Vector2());
    // Two adjoining optical looms can share one wider strap if their
    // envelopes touch. Never put a strap between touching jackets.
    const limit=index<nominal ? .12 : count>256 ? .20 : .12;
    if(Math.max(size.x,size.y)>limit||Math.min(size.x,size.y)>.12)continue;
    const center=box.getCenter(new T.Vector2());
    const half=station.width/2;
    const start=new T.Vector3(center.x,station.at-half,-center.y),end=start.clone().setY(station.at+half);
    if(frame){start.applyMatrix4(frame);end.applyMatrix4(frame);}
    const axis=new T.CurvePath<Point>();
    axis.add(new T.LineCurve3(start,end));
    if(obstacles.hit(axis,size.length()/2,rackId))continue;
    const band=wrap(station,cuts);
    if(frame)band.applyMatrix4(frame);
    band.computeBoundingBox();
    const bounds=band.boundingBox!;
    const center3=bounds.getCenter(new T.Vector3());
    if(bounds.min.y<roof||placed.some(box=>box.intersectsBox(bounds)||
      index>=nominal&&box.getCenter(new T.Vector3()).distanceTo(center3)<.095)){band.dispose();continue;}
    result.push(band);placed.push(bounds);
   }
  }
 }
 return result;
}
