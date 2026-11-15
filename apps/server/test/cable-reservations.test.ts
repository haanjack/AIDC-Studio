import {expect,it} from 'vitest';
import * as T from 'three';
import {cableCapsulePoints,rackPatchLead} from '../../web/src/viewer/cableGeometry.ts';
import {CableReservations} from '../../web/src/viewer/cableReservations.ts';
const flat=(c:T.Curve<T.Vector3>):T.Curve<T.Vector3>[]=>c instanceof T.CurvePath?c.curves.flatMap(flat):[c];
function verify(curve:T.Curve<T.Vector3>){
 const points=cableCapsulePoints(curve),lines=points.slice(1).map((p,i)=>new T.Line3(points[i],p));let error=0;const target=new T.Vector3();
 for(const p of curve.getPoints(4000))error=Math.max(error,Math.min(...lines.map(line=>line.closestPointToPoint(p,true,target).distanceTo(p))));
 expect(points[0]).toEqual(curve.getPoint(0));expect(points.at(-1)).toEqual(curve.getPoint(1));expect(error).toBeLessThanOrEqual(.00005+1e-10);
 expect(lines.every(line=>line.distance()<=.025+1e-10)).toBe(true);return points.length;
}
it('bounds actual Bezier deviation for tight bends and long nearly straight curves',()=>{
 const h=.015*4/3*Math.tan(Math.PI/8);
 for(const curve of [new T.CubicBezierCurve3(new T.Vector3(0,0,0),new T.Vector3(h,0,0),new T.Vector3(.015,.015-h,0),new T.Vector3(.015,.015,0)),new T.CubicBezierCurve3(new T.Vector3(),new T.Vector3(1,.0001,0),new T.Vector3(2,-.0001,0),new T.Vector3(3,0,0)),new T.QuadraticBezierCurve3(new T.Vector3(),new T.Vector3(0,1,0),new T.Vector3(1,1,0))])verify(curve);
});
it('uses the quartic slack bound without oversampling a long service cord',()=>{
 const points=[new T.Vector3(0,1,0),new T.Vector3(0,1,-.1),new T.Vector3(),new T.Vector3(1,.85,.1),new T.Vector3(1,2,.1)],guides=[new T.Vector3(1,.7,-.1),new T.Vector3(1,.7,.055),new T.Vector3(1,.745,.1),points[3]],lead=rackPatchLead(points,guides),slack=flat(lead).find(c=>c.constructor.name==='RelaxedLead')!;
 expect(slack).toBeDefined();expect(verify(slack)).toBeLessThan(Math.ceil(slack.getLength()/.003)/4);
 expect(()=>cableCapsulePoints(slack,0)).toThrow(/bounds/);
});
it('retains finite-capsule clearance across cached queries, removal, forks and large coordinates',()=>{
 for(const offset of [0,-900,900]){
  const space=new CableReservations(),line=(y:number,start=0,end=1)=>new T.LineCurve3(new T.Vector3(offset+start,y,0),new T.Vector3(offset+end,y,0)),reserved=space.sample([line(0)],'one',.003)!;
  space.add(reserved);const fork=space.fork(),crossing=space.sample([line(.005)],'two',.003)!,separate=space.sample([line(.007)],'two',.003)!,beyond=space.sample([line(0,1.02,1.1)],'two',.003)!;
  for(let i=0;i<3;i++){expect(space.clearList(crossing)).toBe(false);expect(space.clearList(separate)).toBe(true);expect(space.clearList(beyond)).toBe(true);expect([...space.conflicts(crossing)]).toEqual(['one']);expect(space.clearList(reserved)).toBe(true);}
  space.remove(reserved);expect(space.clearList(crossing)).toBe(true);expect(fork.clearList(crossing)).toBe(false);
 }
});
