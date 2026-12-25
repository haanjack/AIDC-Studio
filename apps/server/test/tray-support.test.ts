import {Box3,Vector3} from 'three';
import {expect,it} from 'vitest';
import {checkTraySupport,inspectTraySupport,type Jacket} from '../../web/src/viewer/geometry/traySupport.ts';
import {settleTray,trayFloor} from '../../web/src/viewer/geometry/traySettlement.ts';
import type {Prim} from '@aidc/core';

function line(run:string,y:number,z=0):Jacket[]{
 return [{run,points:[new Vector3(0,y,z),new Vector3(1,y,z)],radius:.002}];
}
const floor=(p:Vector3,r:number)=>p.y-r<=.003;
it('traces stacked jackets back through each supported layer regardless of run order',()=>{
 const top=line('top',.0102),middle=line('middle',.0061),bottom=line('bottom',.002);
 for(const groups of [[top,middle,bottom],[bottom,middle,top]]){
  const result=inspectTraySupport(groups,floor);
  expect(result.free).toHaveLength(0);
  expect(result.review).toEqual(expect.arrayContaining([
   expect.objectContaining({part:'top',restsOn:['middle'],status:'stacked'}),
   expect.objectContaining({part:'middle',restsOn:['bottom'],status:'stacked'}),
  ]));
  expect(inspectTraySupport(groups,()=>false).free).toHaveLength(3);
 }
});

it('does not treat a side neighbour or a vertical air gap as a load path',()=>{
 const bottom=line('bottom',.002);
 const upper=line('upper',.0069);
 const side=line('side',.002,.004);
 const seat=(p:Vector3,r:number)=>p.z===0&&floor(p,r);
 const {free}=inspectTraySupport([bottom,upper,side],seat);
 expect(free.map(s=>s.lines[0].run)).toEqual(['upper','side']);
});

it('splits a partly supported span without granting support beyond the last bearing',()=>{
 const {free,review}=inspectTraySupport([line('top',.006),line('lower',.002)],(p,r)=>floor(p,r)&&p.x<.42);
 expect(review[0].status).toBe('partial');
 expect(free[0].length).toBeCloseTo(.58);
});

const deck={emitter:'tray',shape:'bar',a:{x:0,y:0,z:.048},b:{x:2,y:0,z:.048},halfW:.15,halfH:.048} as Prim;
const rungs=Array.from({length:17},(_,i)=>new Box3(new Vector3(i/8-.012,0,-.15),new Vector3(i/8+.012,.012,.15)));
function bundle(run:string,y:number,z=0){
 const points=Array.from({length:81},(_,i)=>new Vector3(i/40,y,z));
 return {run,points,radius:.002};
}

it('lowers suspended looms onto steel and other jackets without moving either guide',()=>{
 for(const reversed of [true,false]){
  const bottom=bundle('bottom',.035),top=bundle('top',.07),side=bundle('side',.05,.035);
  const lines=[top,bottom,side];
  if(reversed)lines.reverse();
  const before=lines.map(l=>l.points.map(p=>p.clone()));
  expect(checkTraySupport(lines.map(l=>[l]),rungs).remaining).toHaveLength(3);
  settleTray(lines.map(l=>({strands:[l.points],radiusM:l.radius})),[deck]);
  expect(checkTraySupport(lines.map(l=>[l]),rungs).remaining).toEqual([]);
  for(const lower of [bottom,side]){
   expect(lower.points[40].y).toBeGreaterThanOrEqual(.014);
   expect(lower.points[40].y).toBeLessThan(.015);
  }
  const spacing=top.points[40].y-bottom.points[40].y;
  expect(spacing).toBeGreaterThanOrEqual(.004);
  expect(spacing).toBeLessThan(.0045);
  lines.forEach((l,i)=>{
   expect(l.points[0]).toEqual(before[i][0]);
   expect(l.points.at(-1)).toEqual(before[i].at(-1));
  });
 }
});

it('keeps a warning when the frame is absent',()=>{
 const missing=bundle('missing',.055);
 settleTray([{strands:[missing.points],radiusM:missing.radius}],[]);
 expect(missing).toEqual(bundle('missing',.055));
 expect(checkTraySupport([[missing]],[]).remaining).toMatchObject([{part:'missing',mm:2000}]);
});

it('preserves the rack entrance while a jacket clears the first rung after the turn',()=>{
 const lead=bundle('turn',.011);
 const opening={...deck,emitter:'drop',a:{x:1,y:0,z:-.12},b:{x:1,y:0,z:.006},halfW:.105} as Prim;
 const minY=trayFloor([deck,opening])(lead.points,lead.radius);
 expect(lead.points[40].y).toBe(.011);
 for(const i of [32,48]){
  expect(lead.points[i].y).toBeGreaterThan(.014);
  expect(minY[i]).toEqual(lead.points[i].y);
 }
 expect(lead.points[0].y).toBe(.011);
 expect(lead.points.at(-1)!.y).toBe(.011);
});

it('lets an upper cable settle past a grazing neighbour instead of balancing on its side',()=>{
 const low=bundle('low',.02),high=bundle('high',.04,.00395);
 settleTray([low,high].map(line=>({strands:[line.points],radiusM:line.radius})),[deck]);
 expect(high.points[40].y).toBeCloseTo(low.points[40].y,6);
});
