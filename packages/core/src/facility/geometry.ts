import type { Hall, Rect, Vec2, Vec3 } from '../model/types.ts';
export type Region = Pick<Hall, 'width'|'depth'|'outline'|'holes'>;
const EPS=1e-7;
export const regionOutline=(r:Region):Vec2[]=>r.outline?.length?r.outline:[{x:0,y:0},{x:r.width,y:0},{x:r.width,y:r.depth},{x:0,y:r.depth}];
export function ringArea(ring:readonly Vec2[]):number { return Math.abs(ring.reduce((s,p,i)=>{const q=ring[(i+1)%ring.length];return s+p.x*q.y-q.x*p.y;},0))/2; }
export function inRing(p:Vec2,ring:readonly Vec2[],boundary=true):boolean {
 let inside=false;
 for(let i=0,j=ring.length-1;i<ring.length;j=i++) { const a=ring[j],b=ring[i];
  const cross=(p.x-a.x)*(b.y-a.y)-(p.y-a.y)*(b.x-a.x);
  if(Math.abs(cross)<EPS&&p.x>=Math.min(a.x,b.x)-EPS&&p.x<=Math.max(a.x,b.x)+EPS&&p.y>=Math.min(a.y,b.y)-EPS&&p.y<=Math.max(a.y,b.y)+EPS)return boundary;
  if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
 }return inside;
}
export const regionContainsPoint=(r:Region,p:Vec2)=>inRing(p,regionOutline(r))&&!(r.holes??[]).some(h=>inRing(p,h,false));
export const regionArea=(r:Region)=>Math.max(0,ringArea(regionOutline(r))-(r.holes??[]).reduce((s,h)=>s+ringArea(h),0));
function touches(a:Vec2,b:Vec2,c:Vec2,d:Vec2):boolean {
 const orient=(p:Vec2,q:Vec2,r:Vec2)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
 const on=(p:Vec2,q:Vec2,r:Vec2)=>Math.abs(orient(p,q,r))<EPS&&r.x>=Math.min(p.x,q.x)-EPS&&r.x<=Math.max(p.x,q.x)+EPS&&r.y>=Math.min(p.y,q.y)-EPS&&r.y<=Math.max(p.y,q.y)+EPS;
 return orient(a,b,c)*orient(a,b,d)<-EPS&&orient(c,d,a)*orient(c,d,b)<-EPS||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);
}
/** Rectilinear regions deliberately share the existing box / plane geometry contract. */
export function validateRegion(r:Region):string[] {
 const errors:string[]=[], outer=regionOutline(r),rings=[outer,...r.holes??[]];
 if(!(Number.isFinite(r.width)&&Number.isFinite(r.depth)&&r.width>0&&r.depth>0&&r.width<=10000&&r.depth<=10000))errors.push('bounds');
 if(rings.length>33||rings.reduce((n,r)=>n+r.length,0)>256)return ['too-many-points'];
 for(const ring of rings) {
  if(ring.length<4||ring.length>128){errors.push('vertices');continue;}
  for(let i=0;i<ring.length;i++) {const a=ring[i],b=ring[(i+1)%ring.length];
   if(!Number.isFinite(a.x)||!Number.isFinite(a.y)||a.x<0||a.y<0||a.x>r.width+EPS||a.y>r.depth+EPS)errors.push('bounds');
   if(Math.abs(a.x-b.x)>EPS&&Math.abs(a.y-b.y)>EPS)errors.push('orthogonal');
   if(Math.hypot(a.x-b.x,a.y-b.y)<EPS)errors.push('zero-edge');
   for(let j=i+2;j<ring.length;j++)if(!(i===0&&j===ring.length-1)&&touches(a,b,ring[j],ring[(j+1)%ring.length]))errors.push('intersection');
  }
  if(ringArea(ring)<EPS)errors.push('area');
 }
 for(let k=1;k<rings.length;k++) {
  if(!rings[k].every(p=>inRing(p,outer,false)))errors.push('hole-outside');
  for(let j=0;j<k;j++) {
   for(let a=0;a<rings[k].length;a++)for(let b=0;b<rings[j].length;b++)if(touches(rings[k][a],rings[k][(a+1)%rings[k].length],rings[j][b],rings[j][(b+1)%rings[j].length]))errors.push('hole-overlap');
   if(j>0&&(inRing(rings[k][0],rings[j])||inRing(rings[j][0],rings[k])))errors.push('hole-overlap');
  }
 }
 return [...new Set(errors)];
}
const cache=new WeakMap<object,{key:string;cells:Rect[]}>();
/** Exact, non-overlapping rectangles; the same cells supply 2D, 3D, exports and analysis. */
export function regionCells(r:Region):Rect[] {
 if(!r.outline?.length&&!r.holes?.length)return [{x:0,y:0,w:r.width,d:r.depth}];
 const key=JSON.stringify([r.width,r.depth,r.outline,r.holes]);
 const previous=cache.get(r);if(previous?.key===key)return previous.cells;
 if(validateRegion(r).length)return [];
 const rings=[regionOutline(r),...r.holes??[]];
 const xs=[...new Set(rings.flatMap(p=>p.map(v=>v.x)))].sort((a,b)=>a-b),ys=[...new Set(rings.flatMap(p=>p.map(v=>v.y)))].sort((a,b)=>a-b);
 const cells:Rect[]=[];
 for(let j=0;j<ys.length-1;j++) {
  let start:number|undefined;
  for(let i=0;i<xs.length;i++) {
   const inside=i<xs.length-1&&regionContainsPoint(r,{x:(xs[i]+xs[i+1])/2,y:(ys[j]+ys[j+1])/2});
   if(inside&&start===undefined)start=xs[i];
   if(!inside&&start!==undefined){const rect={x:start,y:ys[j],w:xs[i]-start,d:ys[j+1]-ys[j]};const above=cells.find(c=>Math.abs(c.x-rect.x)<EPS&&Math.abs(c.w-rect.w)<EPS&&Math.abs(c.y+c.d-rect.y)<EPS);if(above)above.d+=rect.d;else cells.push(rect);start=undefined;}
  }
 }
 cache.set(r,{key,cells});return cells;
}
export function regionContainsRect(r:Region,rect:Rect):boolean {
 if(!Number.isFinite(rect.x)||!Number.isFinite(rect.y)||!Number.isFinite(rect.w)||!Number.isFinite(rect.d)||rect.w<0||rect.d<0)return false;
 const area=rect.w*rect.d;
 if(area<=0)return regionContainsPoint(r,{x:rect.x,y:rect.y})&&regionContainsPoint(r,{x:rect.x+rect.w,y:rect.y+rect.d});
 const covered=regionCells(r).reduce((s,c)=>s+Math.max(0,Math.min(c.x+c.w,rect.x+rect.w)-Math.max(c.x,rect.x))*Math.max(0,Math.min(c.y+c.d,rect.y+rect.d)-Math.max(c.y,rect.y)),0);
 return covered>0&&Math.abs(covered-area)<=1e-6*area;
}
export function regionContainsPolyline(r:Region,points:readonly (Vec2|Vec3)[]):boolean {
 const rings=[regionOutline(r),...r.holes??[]];
 for(let i=0;i<points.length;i++) {
  if(!regionContainsPoint(r,points[i]))return false;
  if(!i)continue;const a=points[i-1],b=points[i],ts=[0,1];
  for(const ring of rings)for(const p of ring){if(Math.abs(b.x-a.x)>EPS){const t=(p.x-a.x)/(b.x-a.x);if(t>0&&t<1)ts.push(t);}if(Math.abs(b.y-a.y)>EPS){const t=(p.y-a.y)/(b.y-a.y);if(t>0&&t<1)ts.push(t);}}
  ts.sort((a,b)=>a-b);for(let j=1;j<ts.length;j++){const t=(ts[j-1]+ts[j])/2;if(!regionContainsPoint(r,{x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t}))return false;}
 }return true;
}
