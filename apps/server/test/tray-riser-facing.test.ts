import {expect,it} from 'vitest';
import * as T from 'three';
import {primAabb,type Prim} from '../../../packages/core/src/index.ts';
import {trayParts,disposeParts} from '../../web/src/viewer/geometry/primMeshes.ts';
import {roundedPath} from '../../web/src/viewer/cableGeometry.ts';
import {auditMountingClearance} from '../../../tools/quality/rack-mounting-clearance.ts';

it.each([[1,0],[-1,0],[0,1],[0,-1]])('faces a registered riser toward its signed approach (%d,%d) and retains its envelope',(dx,dy)=>{
  const common={cls:'IN-overhead',shape:'bar',system:'trays',tier:'T1',refId:'riser',meta:{kind:'drop'},layer:'drops'} as const;
  const approach:Prim={...common,id:'tray:riser/s1',emitter:'tray',a:{x:-dx*.6,y:-dy*.6,z:2.842},b:{x:0,y:0,z:2.842},halfW:.156,halfH:.048};
  const riser:Prim={...common,id:'drop:riser/s2',emitter:'drop',a:{x:0,y:0,z:2.8},b:{x:0,y:0,z:3.2},halfW:.15,halfH:.15};
  const parts=trayParts([riser,approach],{detailed:true}),vertical=parts.filter(p=>p.primId===riser.id),expected=primAabb(riser),bounds=new T.Box3();
  try{
    for(const part of vertical){part.g.computeBoundingBox();bounds.union(part.g.boundingBox!);}
    expect(bounds.min.x).toBeCloseTo(expected.min.x,6);expect(bounds.max.x).toBeCloseTo(expected.max.x,6);expect(bounds.min.z).toBeCloseTo(-expected.max.y,6);expect(bounds.max.z).toBeCloseTo(-expected.min.y,6);expect(bounds.min.y).toBeCloseTo(expected.min.z,6);expect(bounds.max.y).toBeCloseTo(expected.max.z,6);
    const path=roundedPath([new T.Vector3(-dx*.5,2.85,dy*.5),new T.Vector3(0,2.85,0),new T.Vector3(0,3.3,0)],.04),metal=auditMountingClearance(vertical.map(p=>({name:p.primId!,geometry:p.g})),[{key:'intake',radiusM:.003,path}]);
    expect(metal.contacts).toEqual([]);
  }finally{disposeParts(parts);}
});

it.each([[1,0],[-1,0],[0,1],[0,-1]])('retains the outer rail opposite a tee (%d,%d)',(dx,dy)=>{
 const common={cls:'IN-overhead',shape:'bar',system:'trays',tier:'T1',meta:{kind:'row'},layer:'tray-t1',emitter:'tray',halfW:.156,halfH:.048} as const;
 const run:Prim={...common,id:'tray:main',a:{x:-dy,y:-dx,z:3},b:{x:dy,y:dx,z:3}};
 const spur:Prim={...common,id:'tray:spur',a:{x:0,y:0,z:3},b:{x:dx,y:dy,z:3}};
 const parts=trayParts([run,spur],{detailed:true});
 try{
  const rails=parts.filter(p=>p.primId===run.id).map(p=>new T.Mesh(p.g));
  const wall=(sign:number)=>new T.Raycaster(new T.Vector3(sign*dx*.2,3,-sign*dy*.2),
    new T.Vector3(-sign*dx,0,sign*dy),0,.1).intersectObjects(rails).length>0;
  expect(wall(-1)).toBe(true);
  expect(wall(1)).toBe(false);
 }finally{disposeParts(parts);}
});

it('opens the top of a riser into a transverse deck and keeps the side web below',()=>{
 const common={cls:'IN-overhead',shape:'bar',system:'trays',tier:'T1',refId:'riser',meta:{kind:'drop'},layer:'drops'} as const;
 const approach:Prim={...common,id:'tray:riser/s1',emitter:'tray',a:{x:-.6,y:0,z:2.942},b:{x:0,y:0,z:2.942},halfW:.156,halfH:.048};
 const riser:Prim={...common,id:'drop:riser/s2',emitter:'drop',a:{x:0,y:0,z:2.9},b:{x:0,y:0,z:3.25},halfW:.15,halfH:.15};
 const upper:Prim={...approach,id:'tray:upper',refId:'upper',meta:{kind:'row',deckZ:3.25},a:{x:0,y:0,z:3.292},b:{x:0,y:1,z:3.292}};
 const parts=trayParts([approach,riser,upper],{detailed:true});
 try{
  const ladder=parts.filter(p=>p.primId===riser.id).map(p=>new T.Mesh(p.g));
  const blocked=(y:number)=>new T.Raycaster(new T.Vector3(-.09,y,-.2),new T.Vector3(0,0,1),0,.1).intersectObjects(ladder).length>0;
  expect(blocked(3.245)).toBe(false);
  expect(blocked(3.08)).toBe(true);
 }finally{disposeParts(parts);}
});
