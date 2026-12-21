import {expect,it} from 'vitest';
import * as T from 'three';
import {TrayRouteNetwork,type CableTray} from '../../../packages/core/src/index.ts';
import {traySampleLimit,trayBundleEnvelope,trayRunCurve,trayCurveAboveCeiling} from '../../web/src/viewer/trayCableRouting.ts';
import {trayJacketSampleGeometry} from '../../web/src/viewer/assets/industrialGeometry.ts';
import {auditCableBends} from '../../../tools/quality/cable-clearance.ts';

it('samples ordinary-sized individual jackets with separated centres instead of enlarging seven strands to represent an aggregate',()=>{
  const path=new T.LineCurve3(new T.Vector3(),new T.Vector3(1,0,0)),radius=.0022;
  for(const detailed of [false,true]){
    const geometry=trayJacketSampleGeometry(path,radius,100,detailed),meta=geometry.userData.aidcTraySample,n=meta.sampled,vertices=geometry.attributes.position.count/n,radials=detailed?16:8,centres:T.Vector3[]=[];
    try{
      expect(n).toBe(detailed?32:8);expect(meta.population).toBe(100);
      for(let strand=0;strand<n;strand++){
        const center=new T.Vector3();for(let j=0;j<radials;j++)center.add(new T.Vector3().fromBufferAttribute(geometry.attributes.position,strand*vertices+j));center.divideScalar(radials);centres.push(center);
        for(let j=0;j<radials;j++)expect(new T.Vector3().fromBufferAttribute(geometry.attributes.position,strand*vertices+j).distanceTo(center)).toBeCloseTo(radius,7);
        expect(Math.hypot(center.y,center.z)+radius).toBeLessThanOrEqual(trayBundleEnvelope(radius,100)+.000001);
      }
      for(let i=0;i<centres.length;i++)for(let j=i+1;j<centres.length;j++)expect(centres[i].distanceTo(centres[j])).toBeGreaterThanOrEqual(radius*2+.0004999);
    }finally{geometry.dispose();}
  }
});

it('uses tangent-continuous intake curves between the unbound endpoints and registered deck route',()=>{
  const trays:CableTray[]=[{id:'row',hallId:'h',kind:'row',widthM:.3,points:[{x:0,y:0,z:2.8},{x:4,y:0,z:2.8}]}],route=new TrayRouteNetwork(trays).route({x:.5,y:.08,z:2.3},{x:3.5,y:-.08,z:2.3},{laneFraction:.5}).route!,curve=trayRunCurve(route.points,route),result=auditCableBends([{key:'sample',rackId:'h',radiusM:.0022,path:curve}]);
  expect(curve.getTangent(0).y).toBeCloseTo(1,6);expect(curve.getTangent(1).y).toBeCloseTo(-1,6);expect(result.continuityPass).toBe(true);expect(result.nonFiniteSamples).toBe(0);
  expect(curve.getPoint(0).toArray()).toEqual([.5,2.3,-.08]);expect(curve.getPoint(1).toArray()).toEqual([3.5,2.3,.08]);
});

it('rejects invalid jacket sizes and population instead of emitting corrupt geometry',()=>{
  const path=new T.LineCurve3(new T.Vector3(),new T.Vector3(1,0,0));
  expect(()=>trayJacketSampleGeometry(path,NaN,4)).toThrow(RangeError);expect(()=>trayBundleEnvelope(.003,0)).toThrow(RangeError);
});

it('raises an outside intake above the side rail before crossing into the tray',()=>{
  const trays:CableTray[]=[{id:'row',hallId:'h',kind:'row',widthM:.3,points:[{x:0,y:0,z:2.8},{x:4,y:0,z:2.8}]}],route=new TrayRouteNetwork(trays).route({x:.5,y:.45,z:2.3},{x:3.5,y:-.45,z:2.3}).route!,curve=trayRunCurve(route.points,route,.003);
  const crossings=Array.from({length:4001},(_,i)=>curve.getPoint(i/4000)).filter(p=>Math.abs(p.z)>.14&&Math.abs(p.z)<.162);
  expect(crossings.length).toBeGreaterThan(0);expect(Math.min(...crossings.map(p=>p.y))).toBeGreaterThan(2.89+.003);
  expect(trayCurveAboveCeiling(curve,.003,3.2)).toBe(false);expect(trayCurveAboveCeiling(curve,.003,2.95)).toBe(true);
});

it('does not descend to a shared attachment and reverse through a zero-radius hairpin',()=>{
  const trays:CableTray[]=[{id:'row',hallId:'h',kind:'row',widthM:.3,points:[{x:0,y:0,z:2.8},{x:4,y:0,z:2.8}]}],route=new TrayRouteNetwork(trays).route({x:1,y:.2,z:2.3},{x:1,y:-.2,z:2.3}).route!,curve=trayRunCurve(route.points,route),bends=auditCableBends([{key:'shared',rackId:'h',radiusM:.003,path:curve}]);
  expect(bends.continuityPass).toBe(true);expect(bends.minimum!.insideRadiusM).toBeGreaterThan(.02);
  expect(curve.getTangent(0).y).toBeCloseTo(1,6);expect(curve.getTangent(1).y).toBeCloseTo(-1,6);
});

it('honours an explicit strand cap and radial segment count for large halls without altering the default sample size',()=>{
  const path=new T.LineCurve3(new T.Vector3(),new T.Vector3(1,0,0)),radius=.0022;
  const capped=trayJacketSampleGeometry(path,radius,100,true,2,8);
  try{
    expect(capped.userData.aidcTraySample.sampled).toBe(2);
    expect(capped.userData.aidcTraySample.population).toBe(100);
  }finally{capped.dispose();}
});

it('reserves short branches first and redistributes their unused share to dense trunks',()=>{
  expect(traySampleLimit([256,8,256,4],400)).toBe(194);
  expect(traySampleLimit([4,8,256,256])).toBe(256);
  const path=new T.LineCurve3(new T.Vector3(),new T.Vector3(1,0,0));
  const geometry=trayJacketSampleGeometry(path,.0022,256,true,192);
  try{
    expect(geometry.userData.aidcTraySample.sampled).toBe(192);
    expect(geometry.userData.aidcTraySample.population).toBe(256);
    expect(trayBundleEnvelope(.0022,192)).toBeGreaterThan(2*trayBundleEnvelope(.0022,32));
  }finally{geometry.dispose();}
});
