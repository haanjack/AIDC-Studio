import {primAabb,type Prim,type Aabb3} from '@aidc/core';
const EPS=1e-6;
/** Plan axis of an axis-parallel horizontal bar / tube (null for vertical or oblique). */
export function barAxis(p: Prim): 'x' | 'y' | null {
  const dx = Math.abs(p.b.x - p.a.x);
  const dy = Math.abs(p.b.y - p.a.y);
  const dz = Math.abs(p.b.z - p.a.z);
  if (dz > EPS) return null;
  if (dx > EPS && dy <= EPS) return 'x';
  if (dy > EPS && dx <= EPS) return 'y';
  return null;
}

export function rackGuideBoxes(p:Prim,trays:readonly Prim[]){
  const box=primAabb(p),parts:{bounds:Aabb3;deco:boolean}[]=[];
  function add(a0:number,a1:number,c0:number,c1:number,z0:number,z1:number,deco=false){
    const point=(a:number,c:number,z:number)=>axis==='x'?{x:a,y:c,z}:{x:c,y:a,z};
    parts.push({bounds:{min:point(a0,Math.min(c0,c1),z0),max:point(a1,Math.max(c0,c1),z1)},deco});
  }
  const axis=p.meta?.axis==='y'?'y':'x',a=p.a[axis],c=axis==='x'?p.a.y:p.a.x;
  const half=p.halfW,low=box.min.z,high=box.max.z;
  // Open waterfall throat. The two ears attach under the tray and
  // the retaining loop is below the turn, clear of both exits.
  const deck=trays.find(t=>barAxis(t)===axis&&Math.abs(Number(t.meta?.deckZ)-high)<EPS&&
    Math.abs((axis==='x'?t.a.y:t.a.x)-c)<EPS&&a>=Math.min(t.a[axis],t.b[axis])-EPS&&a<=Math.max(t.a[axis],t.b[axis])+EPS);
  for(const side of [-1,1]){
    const edge=c+side*(half-.002),lip=a+side*(half-.002);
    add(a-.012,a+.012,edge-.002,edge+.002,low,high);
    add(a-half,a+half,edge-.002,edge+.002,low,low+.01);
    add(lip-.002,lip+.002,c-half,c+half,low,low+.01);
    if(deck)add(a-.012,a+.012,edge,c+side*deck.halfW,high-.01,high-.006,true);
  }
  return parts;
}

export function trayProfile(p:Prim,axis:'x'|'y',trays:readonly Prim[],registeredRisers:readonly Prim[]){
  const across=axis==='x'?'y':'x';
  const a0=Math.min(p.a[axis],p.b[axis]),a1=Math.max(p.a[axis],p.b[axis]),mid=(a0+a1)/2;
  const c=p.a[across],hw=p.halfW,z0=p.a.z-p.halfH,z1=p.a.z+p.halfH;
  const deck=Number(p.meta?.deckZ);
  // A landing can straddle multiple segments, including a neighbouring tee.
  const rungOpenings:[number,number][]=[],throats:[number,number][]=[];
  if(p.meta?.kind==='drop'){
    // Leave room for the intake bend at a free equipment end.
    const at=p.a[axis]-mid;
    rungOpenings.push([at-.12,at+.12]);
  }
  for(const d of registeredRisers){
    if(!Number.isFinite(deck)||Math.min(Math.abs(d.a.z-deck),Math.abs(d.b.z-deck))>EPS)continue;
    if(Math.abs(d.a[across]-c)>hw+d.halfW)continue;
    const at=d.a[axis]-mid;
    throats.push([at,d.halfW+.004]);
    const opening=d.meta?.kind==='rack-drop'?d.halfW+.11:.16;
    if(at+opening>=a0-mid&&at-opening<=a1-mid)rungOpenings.push([at-opening,at+opening]);
  }
  const railOpenings:[number,number,number?][]=[];
  for(const q of trays){
    if(barAxis(q)!==across||Math.abs(q.a.z-p.a.z)>EPS||q.tier!==p.tier)continue;
    if(c<Math.min(q.a[across],q.b[across])-EPS||c>Math.max(q.a[across],q.b[across])+EPS)continue;
    const at=q.a[axis];
    if(at+q.halfW<a0||at-q.halfW>a1)continue;
    // Local +Z maps to -Y on an X run and +X on a rotated Y run.
    // A tee only breaks the receiving channel, a crossing breaks both.
    const lo=Math.min(q.a[across],q.b[across]),hi=Math.max(q.a[across],q.b[across]);
    const direction=lo>=c-EPS?1:hi<=c+EPS?-1:0;
    railOpenings.push([at-mid-q.halfW,at-mid+q.halfW,direction*(axis==='x'?-1:1)]);
  }
  railOpenings.sort((a,b)=>a[0]-b[0]);
  return {a0,a1,c,hw,z0,z1,dimensions:{length:a1-a0,width:2*hw,height:z1-z0,throats,rungOpenings,railOpenings}};
}
