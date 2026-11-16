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
