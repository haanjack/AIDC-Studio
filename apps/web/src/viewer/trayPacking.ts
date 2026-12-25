// Centre-out hexagonal packing keeps the sampled cross section round. A
// smaller sample is a subset of the same section, including on tight bends.
export const TRAY_STRAND_LIMIT=256;
const centres:{x:number;y:number;r:number}[]=[];
const rings=Math.ceil(Math.sqrt(TRAY_STRAND_LIMIT));
for(let row=-rings;row<=rings;row++)for(let col=-rings;col<=rings;col++){
 const x=col+row*.5,y=row*Math.sqrt(3)/2;
 centres.push({x,y,r:Math.sqrt(col*col+col*row+row*row)});
}
centres.sort((a,b)=>a.r-b.r||a.y-b.y||a.x-b.x);

export function trayStrandOffset(index:number,radiusM:number){
 const {x,y}=centres[index],pitch=2*radiusM+.0005;
 return {x:x*pitch,y:y*pitch};
}

export function trayBundleEnvelope(radiusM:number,count:number){
 if(!Number.isFinite(radiusM)||radiusM<=0||!Number.isFinite(count)||count<1)throw new RangeError('Invalid tray jacket population');
 const n=Math.min(TRAY_STRAND_LIMIT,Math.floor(count));
 return centres[n-1].r*(2*radiusM+.0005)+radiusM;
}

/** Fit the sample across the unmodified 31 mm side opening with a
 * millimetre of clearance on each edge. Depth is along the slot. */
export function rackEntryLayout(radiusM:number,count:number){
 const half=.0145-radiusM,pitch=2*radiusM+.0005;
 const columns=Math.max(1,1+Math.floor(2*half/pitch)),rows=Math.ceil(count/columns);
 return {half,pitch,columns,rows,halfDepth:(rows-1)*pitch/2};
}

type GuideCircle={x:number;y:number;r:number};
export type GuideIntake={point:{x:number;y:number};bundle:{sampleCount:number;radius:number};x:number;y:number};

/** Reserve disjoint sections in the retaining loop. Move the largest trunk
 * off centre if smaller ones cannot fit beside it. A denser guide may cap
 * the sample, always at both ends of a run. Counts in the BOM stay intact. */
export function packGuide(guide:{a:{x:number;y:number};halfW:number},entries:GuideIntake[]){
 const half=guide.halfW-.006;
 const size=(e:GuideIntake)=>trayBundleEnvelope(e.bundle.radius,e.bundle.sampleCount);
 function place(bias:number){
  const occupied:GuideCircle[]=[];
  for(const e of entries){
   const r=size(e),room=half-r;
   if(room<0)return false;
   let best:GuideCircle|undefined,score=Infinity;
   const targetX=occupied.length?e.x:e.x*bias,targetY=occupied.length?e.y:e.y*bias;
   const steps=Math.ceil(room/.002);
   for(let i=-steps;i<=steps;i++)for(let j=-steps;j<=steps;j++){
    const x=i*room/(steps||1),y=j*room/(steps||1);
    const d=(x-targetX)**2+(y-targetY)**2;
    if(d>=score||occupied.some(p=>(x-p.x)**2+(y-p.y)**2<(r+p.r+.001)**2))continue;
    best={x,y,r};score=d;
   }
   if(!best)return false;
   occupied.push(best);
  }
  occupied.forEach(({x,y},i)=>Object.assign(entries[i].point,{x:guide.a.x+x,y:guide.a.y+y}));
  return true;
 }
 for(;;){
  entries.sort((a,b)=>size(b)-size(a));
  if(place(0)||place(1)||place(-2))return true;
  const largest=entries.find(e=>e.bundle.sampleCount>1);
  if(!largest)return false;
  largest.bundle.sampleCount=Math.max(1,Math.floor(largest.bundle.sampleCount*.85));
 }
}

// A few thick management leads must not set the pitch of hundreds of
// optical strands. Give each diameter its own throat along the brush.
export function entryBundles<T extends {radius:number}>(slots:readonly T[]){
 // A small mixed loom already fits one strap and can share a bend.
 const largest=Math.max(...slots.map(s=>s.radius));
 if(slots.length&&slots.length<=TRAY_STRAND_LIMIT&&rackEntryLayout(largest,slots.length).halfDepth+largest<=.056)
  return [{members:slots.slice(),distance:0}];
 const groups=new Map<number,T[]>();
 for(const slot of slots){
  const group=groups.get(slot.radius)??[];
  group.push(slot);groups.set(slot.radius,group);
 }
 const result:{members:T[];distance:number}[]=[];
 let edge=0;
 // Input is ordered along the brush. Keep the guide-side order at the
 // opening too, so an outer management loom need not cross the optics.
 const rank=new Map(slots.map((slot,i)=>[slot,i]));
 const median=(list:T[])=>rank.get(list[Math.floor(list.length/2)])!;
 for(const [radius,list] of [...groups].sort(([,a],[,b])=>median(a)-median(b))){
  const capacity=Math.min(TRAY_STRAND_LIMIT,rackEntryLayout(radius,1).columns*Math.floor(.112/(2*radius+.0005)));
  const chunks=Math.ceil(list.length/Math.max(1,capacity));
  for(let j=0;j<chunks;j++){
   const members=list.slice(Math.floor(j*list.length/chunks),Math.floor((j+1)*list.length/chunks));
   const half=rackEntryLayout(radius,members.length).halfDepth+radius;
   const distance=result.length?edge+.04+half:0;
   result.push({members,distance});
   edge=distance+half;
  }
 }
 return result;
}
