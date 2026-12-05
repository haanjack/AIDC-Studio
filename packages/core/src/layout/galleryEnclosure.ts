import type { Hall, LayoutReservation, Rect, Vec3 } from '../model/types.ts';

export interface GalleryOpening {
  lo: number;
  hi: number;
  bottom: number;
  top: number;
}

export function galleryDoor(hall:Hall,wall:LayoutReservation){
  const side=wall.id.slice(`cdu-gallery-wall:${hall.id}:`.length).split(':')[0];
  return hall.keepouts.find(k=>k.id===`cdu-gallery-door:${hall.id}:${side}`);
}

/** The rectangular sleeve envelope for a level pipe crossing the rack-side wall. */
export function galleryPipeOpening(axis:'x'|'y',wall:Rect,height:number,a:Vec3,b:Vec3,clearance:number,door?:GalleryOpening):GalleryOpening|undefined {
  const normal=axis==='x'?'y':'x';
  const inner=wall[normal],outer=inner+(axis==='x'?wall.d:wall.w);
  if(Math.abs(a[axis]-b[axis])>1e-6||Math.abs(a.z-b.z)>1e-6
     ||Math.min(a[normal],b[normal])>inner-clearance+1e-6||Math.max(a[normal],b[normal])<outer+clearance-1e-6)return;
  const lo=a[axis]-clearance,hi=a[axis]+clearance,bottom=a.z-clearance,top=a.z+clearance;
  if(lo<=wall[axis]||hi>=wall[axis]+(axis==='x'?wall.w:wall.d)||bottom<=0||top>=height)return;
  if(door&&lo<door.hi&&hi>door.lo&&bottom<door.top&&top>door.bottom)return;
  return {lo,hi,bottom,top};
}

/** Subtract overlapping two-dimensional openings from the wall face. */
export function galleryWallPanels(face:GalleryOpening,openings:readonly GalleryOpening[]):GalleryOpening[] {
  const clipped=openings.map(o=>({lo:Math.max(face.lo,o.lo),hi:Math.min(face.hi,o.hi),
    bottom:Math.max(face.bottom,o.bottom),top:Math.min(face.top,o.top)})).filter(o=>o.hi>o.lo&&o.top>o.bottom);
  const edges=[...new Set([face.lo,face.hi,...clipped.flatMap(o=>[o.lo,o.hi])])].sort((a,b)=>a-b);
  const panels:GalleryOpening[]=[];
  for(let i=1;i<edges.length;i++){
    const lo=edges[i-1],hi=edges[i];
    let bottom=face.bottom;
    for(const opening of clipped.filter(o=>o.lo<hi&&o.hi>lo).sort((a,b)=>a.bottom-b.bottom)){
      if(opening.bottom>bottom)panels.push({lo,hi,bottom,top:opening.bottom});
      bottom=Math.max(bottom,opening.top);
    }
    if(bottom<face.top)panels.push({lo,hi,bottom,top:face.top});
  }
  return panels;
}
