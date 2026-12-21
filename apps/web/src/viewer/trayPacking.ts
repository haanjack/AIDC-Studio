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
