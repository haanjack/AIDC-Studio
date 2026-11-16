import {expect,it} from 'vitest';
import * as T from 'three';
import {auditCableClearance,auditCableBends,cableSegmentDistanceSquared,type CableTrace} from '../../../tools/quality/cable-clearance.ts';
const v=(x:number,y=0,z=0)=>new T.Vector3(x,y,z);
const line=(key:string,a:T.Vector3,b:T.Vector3,radiusM=.003):CableTrace=>({key,rackId:'rack',radiusM,path:new T.LineCurve3(a,b),port:key});

it.each([
 [v(-1),v(1),v(0,-1),v(0,1),0],
 [v(-1),v(1),v(0,-1,.5),v(0,1,.5),.25],
 [v(0),v(1),v(2,1),v(2,2),2],
 [v(0),v(1),v(0,.006),v(1,.006),.006**2],
 [v(0),v(1),v(1),v(0),0],
 [v(0),v(0),v(1),v(2),1],
 [v(.5,1),v(.5,1),v(0),v(1),1],
 [v(0),v(1),v(.5,1),v(.5,1),1],
 [v(0),v(0),v(0,0,2),v(0,0,2),4],
] as const)('measures bounded segments with endpoint/parallel/degenerate cases %#',(a,b,c,d,expected)=>{
 const actual=cableSegmentDistanceSquared(a,b,c,d),reverse=cableSegmentDistanceSquared(c,d,a,b);
 expect(actual.distanceSquared).toBeCloseTo(expected,12);expect(reverse.distanceSquared).toBeCloseTo(expected,12);
 expect(actual.s).toBeGreaterThanOrEqual(0);expect(actual.s).toBeLessThanOrEqual(1);expect(actual.t).toBeGreaterThanOrEqual(0);expect(actual.t).toBeLessThanOrEqual(1);
});

it('detects a curved service crossing that no horizontal/vertical straight check can see',()=>{
 const arch=new T.QuadraticBezierCurve3(v(-.1),v(0,.1),v(.1)),a={...line('curved',v(0),v(1)),path:arch},b=line('crossing',v(0,.05,-.02),v(0,.05,.02));
 const result=auditCableClearance([a,b]);
 expect(result.sampledSeparationPass).toBe(false);expect(result.penetratingJacketPairs).toBe(1);expect(result.witnesses).toHaveLength(1);
 expect(result.witnesses[0].gapM).toBeCloseTo(-.006,5);expect(result.witnesses[0].point[1]).toBeCloseTo(.05,5);
 // A nearby curve with an overlapping bounding box is not automatically contact.
 expect(auditCableClearance([a,line('clear',v(0,.07,-.02),v(0,.07,.02))]).sampledSeparationPass).toBe(true);
});

it('counts each physical pair once, preserves jacket thickness and distinguishes touching from penetrating',()=>{
 const a=line('a',v(0),v(.2)),b=line('b',v(0,.005),v(.2,.005)),before=JSON.stringify([a,b]);
 const result=auditCableClearance([a,b],{straightStepM:.002});
 expect(result.penetratingJacketPairs).toBe(1);expect(result.witnesses[0].gapM).toBeCloseTo(-.001,10);
 expect(JSON.stringify([a,b])).toBe(before);
 expect(auditCableClearance([a,line('touch',v(0,.006),v(.2,.006))]).sampledSeparationPass).toBe(true);
 expect(auditCableClearance([a,line('almost-touch',v(0,.0059),v(.2,.0059))]).sampledSeparationPass).toBe(true);
});

it('states the per-rack scope, excludes adjacent segments of the same jacket and rejects duplicate physical keys',()=>{
 const a=line('a',v(0),v(.1)),same=auditCableClearance([a]);expect(same.sampledSeparationPass).toBe(true);
 expect(auditCableClearance([a,{...line('b',v(0),v(.1)),rackId:'other'}]).sampledSeparationPass).toBe(true);
 expect(()=>auditCableClearance([a,a])).toThrow(/distinct/);expect(auditCableClearance([]).sampledSeparationPass).toBe(false);
 expect(same.scope).toMatch(/different racks/);expect(same.scope).toMatch(/supports/);
});

it('distinguishes bend radius from jacket radius and exposes an actual tangent reversal',()=>{
 const curve=new T.QuadraticBezierCurve3(v(0),v(.1),v(.1,.1)),trace={...line('bend',v(0),v(1)),attachment:'aoc',path:curve};
 const result=auditCableBends([trace]);
 expect(result.minimum!.centerlineRadiusM).toBeCloseTo(.1/Math.SQRT2,10);
 expect(result.minimum!.insideRadiusM).toBeCloseTo(.1/Math.SQRT2-.003,10);
 expect(result.minimum!.insideRadiusToDiameter).toBeCloseTo((.1/Math.SQRT2-.003)/.006,10);
 expect(result.byAttachment.aoc).toEqual(result.minimum);expect(result.manufacturerLimitsVerified).toBe(false);
 const back=new T.CurvePath<T.Vector3>();back.add(new T.LineCurve3(v(0),v(1)));back.add(new T.LineCurve3(v(1),v(0)));
 const reversed=auditCableBends([{...trace,path:back}]);expect(reversed.continuityPass).toBe(false);expect(reversed.discontinuousJoins).toBe(1);expect(reversed.maxJoinAngleDeg).toBeCloseTo(180,10);
});

it('rejects invalid or empty geometry instead of reporting a successful empty audit',()=>{
 const a=line('a',v(0),v(.1)),empty={...a,path:new T.CurvePath<T.Vector3>()};
 expect(()=>auditCableClearance([empty])).toThrow(/Unmeasurable/);expect(()=>auditCableBends([empty])).toThrow(/Unmeasurable/);
 expect(()=>auditCableClearance([{...a,radiusM:NaN}])).toThrow(/radius/);
 expect(()=>auditCableClearance([line('bad',v(NaN),v(1))])).toThrow(/Unmeasurable/);
 expect(()=>auditCableClearance([a],{curveStepM:0})).toThrow(/resolution/);
 expect(()=>auditCableClearance([a],{witnessLimit:-1})).toThrow(/resolution/);
});

it('attributes the worst physical-pair contact to actual curve sections without changing geometry metrics',()=>{
 const path=new T.CurvePath<T.Vector3>();path.add(new T.LineCurve3(v(-1,-1),v(0,-1)));path.add(new T.LineCurve3(v(0,-1),v(0,1)));
 const a={...line('a',v(0),v(1)),path},b=line('b',v(-.1,0),v(.1,0)),plain=auditCableClearance([a,b]),tagged=auditCableClearance([{...a,sectionRoles:['service-fan','side-return']},{...b,sectionRoles:['manager-transition']}]);
 expect(tagged.penetratingJacketPairs).toBe(plain.penetratingJacketPairs);expect(tagged.minCandidateGapM).toBe(plain.minCandidateGapM);expect(tagged.segments).toBe(plain.segments);expect(tagged.testedSegmentPairs).toBe(plain.testedSegmentPairs);
 expect(tagged.bySectionPair).toEqual({'manager-transition / side-return':1});expect(plain.bySectionPair).toEqual({'unclassified / unclassified':1});
 expect(tagged.witnesses[0].point).toEqual(plain.witnesses[0].point);expect(tagged.witnesses[0].gapM).toBe(plain.witnesses[0].gapM);
 expect(new Set([tagged.witnesses[0].sectionRoleA,tagged.witnesses[0].sectionRoleB])).toEqual(new Set(['side-return','manager-transition']));
 const reversed=auditCableClearance([{...b,sectionRoles:['manager-transition']},{...a,sectionRoles:['service-fan','side-return']}]);expect(reversed.bySectionPair).toEqual(tagged.bySectionPair);
 expect(()=>auditCableClearance([{...a,sectionRoles:['service-fan']}])).toThrow(/section roles/);
 expect(()=>auditCableClearance([{...b,sectionRoles:['invalid' as never]}])).toThrow(/section roles/);
});
