import {expect,it} from 'vitest';
import * as T from 'three';
import {CableReservations} from '../../web/src/viewer/cableReservations.ts';
import {FanSampleCache,FanReservationSpace} from '../../web/src/viewer/fanSampleCache.ts';
import {createReferenceProject,analyzeProject,rackCableGroups,resolveCatalog} from '../../../packages/core/src/index.ts';
import {physicalJacketKey,type PhysicalRackJacket} from '../../web/src/viewer/physicalRackJackets.ts';
import {packRackDensePassages} from '../../web/src/viewer/rackDensePassages.ts';
import {packRackServiceFans} from '../../web/src/viewer/rackServiceFans.ts';
import {packRackLocalCords} from '../../web/src/viewer/rackLocalCords.ts';
const line=(owner:string,z=0)=>new CableReservations().sample([new T.LineCurve3(new T.Vector3(-.04,0,z),new T.Vector3(.04,0,z))],owner,.003)!;
const geometry=(list:ReturnType<typeof line>)=>list.map(s=>({owner:s.owner,r:s.r,a:s.a.toArray(),b:s.b.toArray(),lo:s.lo.toArray(),hi:s.hi.toArray()}));

it.each([0,.1234567890123,1e6])('reconstructs exact Float64 capsules after eviction at %s metres',offset=>{
 const cache=new FanSampleCache(1,0),curve=new T.CubicBezierCurve3(new T.Vector3(offset,.3,0),new T.Vector3(offset+.13,.21,-.03),new T.Vector3(offset+.04,.1,-.1),new T.Vector3(offset+.2,.08,-.12)),source=new CableReservations().sample([curve],'curved',.003)!,candidate=cache.wrap({kind:'curved'},source),expected=geometry(source);
 cache.wrap({},line('other'));const restored=candidate.samples;expect(restored).not.toBe(source);expect(geometry(restored)).toEqual(expected);expect(restored.every(s=>s.r===.00315)).toBe(true);expect(candidate.kind).toBe('curved');expect(cache.statistics.residentCandidates).toBeLessThanOrEqual(1);
});
it('pins active segment identities through eviction, independent forks and final removal',()=>{
 const cache=new FanSampleCache(1,0),space=new FanReservationSpace(cache),candidate=cache.wrap({},line('a')),original=candidate.samples,query=line('q',.001);
 space.add(original);const child=space.fork();cache.wrap({},line('eviction'));cache.clear();expect(candidate.samples).toBe(original);
 space.remove(candidate.samples);expect(space.clearList(query)).toBe(true);expect(child.clearList(query)).toBe(false);expect(candidate.samples).toBe(original);
 child.remove(candidate.samples);cache.clear();expect(candidate.samples).not.toBe(original);expect(child.clearList(query)).toBe(true);child.dispose();space.dispose();
});
it('preserves reservation answers and leaves no removed-candidate ghosts during repeated choices',()=>{
 const cache=new FanSampleCache(1,0),space=new FanReservationSpace(cache),plain=new CableReservations(),candidates=[0,.0062,.015].map((z,i)=>cache.wrap({},line('c'+i,z))),query=line('q',.003);
 for(let round=0;round<3;round++)for(const c of candidates){const selected=c.samples;space.add(selected);plain.add(selected);for(const other of candidates){expect([...space.conflicts(other.samples)].sort()).toEqual([...plain.conflicts(other.samples)].sort());}cache.wrap({},line('evict'));expect(c.samples).toBe(selected);space.remove(c.samples);plain.remove(selected);expect(space.clearList(query)).toBe(true);}
 space.dispose();cache.clear();expect(cache.statistics.residentCandidates).toBe(0);
});
it('disposes trial pins without invalidating a retained trial',()=>{
 const cache=new FanSampleCache(1,0),fixed=new FanReservationSpace(cache),first=fixed.fork(),retained=fixed.fork(),c=cache.wrap({},line('a')),original=c.samples;
 first.add(original);retained.add(original);cache.wrap({},line('evict'));first.dispose();cache.clear();expect(c.samples).toBe(original);expect(retained.clearList(line('query',.001))).toBe(false);
 retained.dispose();cache.clear();expect(c.samples).not.toBe(original);fixed.dispose();
});
it('keeps small plans unpacked and switches budgets without losing existing trial pins',()=>{
 const cache=new FanSampleCache(1,10),space=new FanReservationSpace(cache),first=cache.wrap({},line('a')),original=first.samples;
 space.add(original);cache.wrap({},line('b'));expect(cache.statistics.compact).toBe(false);expect(cache.statistics.packedBytes).toBe(0);
 cache.wrap({},line('c'));expect(cache.statistics.compact).toBe(true);expect(first.samples).toBe(original);expect(space.clearList(line('query',.001))).toBe(false);
 space.remove(first.samples);cache.clear();expect(first.samples).not.toBe(original);expect(space.clearList(line('query',.001))).toBe(true);space.dispose();
});
it('rejects malformed batches instead of changing radius or capsule bounds',()=>{
 expect(()=>new FanSampleCache(0)).toThrow('budget');const cache=new FanSampleCache();expect(()=>cache.wrap({},[])).toThrow('nonempty');
 const a=line('a'),b=line('b');expect(()=>cache.wrap({},[...a,...b])).toThrow('one owner');
 const invalid=line('a');invalid[0].lo.x-=.001;expect(()=>cache.wrap({},invalid)).toThrow('bounds');
 const candidate=cache.wrap({},a);expect(()=>cache.wrap({},candidate.samples)).toThrow('new nonempty');
});
it('keeps a complete computed service plan identical at opposite memory budgets',()=>{
 const project=createReferenceProject({pods:1,racksPerRow:1,calibrate:false}).project,catalog=resolveCatalog(project),rack=project.equipment.find(r=>catalog.items.get(r.catalogId)?.category==='cpu-rack')!,analysis=analyzeProject(project),groups=rackCableGroups(project,analysis,rack.hallId,{rackIds:[rack.id],detail:true,limit:65536}).groups,before=JSON.stringify([project,groups]);
 const create=()=>{const jackets=new Map<string,PhysicalRackJacket>();for(const g of groups){const key=physicalJacketKey(g);if(!jackets.has(key))jackets.set(key,{key,group:g,points:structuredClone(g.points),leadGuides:structuredClone(g.leadGuides),radiusM:g.termination.radiusM,managerFits:g.managerFits!==false,roofFits:true,logicalAddresses:[g.port!]});}packRackDensePassages(project,jackets.values(),['cpu-rack']);packRackLocalCords(project,jackets.values());return jackets;};
 const a=create(),b=create(),policy={modes:[3,2,0,1,4] as const,smallSteps:300,largeSteps:600};
 packRackServiceFans(project,a.values(),['cpu-rack'],{...policy,sampleCache:{decodedLimit:1,compactAfterSegments:Number.MAX_SAFE_INTEGER}});
 packRackServiceFans(project,b.values(),['cpu-rack'],{...policy,sampleCache:{decodedLimit:1,compactAfterSegments:0}});
 expect(a.size).toBe(60);expect([...b.values()].every(j=>j.fanFits)).toBe(true);
 const records=(map:typeof a)=>[...map.values()].map(j=>({points:j.points,guides:j.leadGuides,waypoints:j.fanWaypoints,fits:j.fanFits,radius:j.radiusM}));expect(records(b)).toEqual(records(a));expect(JSON.stringify([project,groups])).toBe(before);
});
