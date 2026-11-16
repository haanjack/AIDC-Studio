import {expect,it} from 'vitest';
import * as T from 'three';
import {cableRadialSegments,cableSweep,cableTubeGeometry,roundedPath} from '../../web/src/viewer/cableGeometry.ts';
import {jacketBundleGeometry} from '../../web/src/viewer/assets/industrialGeometry.ts';

it('refines silhouettes inside the same cable radius while retaining every ordinary ring vertex and UV',()=>{
  const origin=new T.Vector3(4.8144,1.6915,-7.5099),paths=[new T.LineCurve3(origin,origin.clone().add(new T.Vector3(.1,.2,.3))),new T.CubicBezierCurve3(origin,origin.clone().add(new T.Vector3(.1,.2,0)),origin.clone().add(new T.Vector3(.2,.1,.1)),origin.clone().add(new T.Vector3(.2,.3,.3))),roundedPath([origin,origin.clone().add(new T.Vector3(.1,0,0)),origin.clone().add(new T.Vector3(.1,.2,0))],.03)];
  for(const path of paths)for(const radius of [.0022,.0045]){
    const low=cableTubeGeometry(path,radius,cableRadialSegments(false)),high=cableTubeGeometry(path,radius,cableRadialSegments(true)),sweep=cableSweep(path),n=low.attributes.position.count/(sweep.segments+1)-1,m=high.attributes.position.count/(sweep.segments+1)-1;
    try{
      expect(m).toBe(n*2);expect(high.index!.count).toBe(low.index!.count*2);
      let maximumRadius=0;
      for(let ring=0;ring<=sweep.segments;ring++){
        const center=sweep.curve.getPointAt(ring/sweep.segments);
        for(let j=0;j<=m;j++)maximumRadius=Math.max(maximumRadius,new T.Vector3().fromBufferAttribute(high.attributes.position,ring*(m+1)+j).distanceTo(center));
        for(let j=0;j<=n;j++)for(const attribute of ['position','normal','uv']){
          const a=low.attributes[attribute],b=high.attributes[attribute];
          for(let component=0;component<a.itemSize;component++)expect(a.array[(ring*(n+1)+j)*a.itemSize+component]).toBe(b.array[(ring*(m+1)+j*2)*b.itemSize+component]);
        }
      }
      expect(maximumRadius).toBeLessThanOrEqual(radius+.000001);
      const midpointRadius=(g:T.BufferGeometry)=>new T.Vector3().fromBufferAttribute(g.attributes.position,0).add(new T.Vector3().fromBufferAttribute(g.attributes.position,1)).multiplyScalar(.5).distanceTo(sweep.curve.getPointAt(0));
      const oldError=radius-midpointRadius(low),newError=radius-midpointRadius(high);
      expect(newError/oldError).toBeLessThan(.27);expect(newError).toBeGreaterThan(0);
    }finally{low.dispose();high.dispose();}
  }
});

it('uses the same physical refinement for thin representative jackets without changing the path',()=>{
  const path=new T.LineCurve3(new T.Vector3(),new T.Vector3(.08,0,0)),a=jacketBundleGeometry(path,.003,false),b=jacketBundleGeometry(path,.003,true);
  try{expect(b.index!.count).toBe(a.index!.count*2);a.computeBoundingBox();b.computeBoundingBox();expect(b.boundingBox!.min.toArray()).toEqual(a.boundingBox!.min.toArray());expect(b.boundingBox!.max.toArray()).toEqual(a.boundingBox!.max.toArray());}finally{a.dispose();b.dispose();}
});
