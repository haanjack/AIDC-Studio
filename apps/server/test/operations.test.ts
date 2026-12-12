import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import type {FastifyInstance} from 'fastify';
import {analyzeProject,createReferenceProject,operationsInventory,type InfrastructureObservation,type OperationsScenario} from '../../../packages/core/src/index.ts';
import {openOperationsStore,type OperationsStore} from '../src/operations.ts';
import {buildServer} from '../src/app.ts';
import {DatabaseSync} from 'node:sqlite';
let dir:string,store:OperationsStore,app:FastifyInstance;
const p=createReferenceProject({pods:1}).project,a=analyzeProject(p);
const scenario:OperationsScenario={name:'Repeatable',durationMin:60,requestedITKW:1000,overheadKW:100,gridLimitKW:900,coolingLimitKW:1200,battery:{capacityKWh:0,maxChargeKW:0,maxDischargeKW:0,initialSoc:0,reserveSoc:0,efficiency:.95},events:[]};
beforeAll(async()=>{dir=await mkdtemp(join(tmpdir(),'aidc-operations-'));store=await openOperationsStore(dir);app=await buildServer({dataDir:join(dir,'routes'),webDist:join(dir,'no-dist'),seed:false,logger:false});});
afterAll(async()=>{store.close();await app.close();await rm(dir,{recursive:true,force:true});});
describe('operations SQLite persistence and API',()=>{
 it('stores immutable design revisions, relationships, input fingerprints and replay after reopening',async()=>{
  const r=store.run(p,a,scenario),again=store.run(p,a,scenario);expect(again.inputHash).toBe(r.inputHash);expect(store.list(p.id)).toHaveLength(2);
  const input=structuredClone(p);input.name='Changed after run';const changed=store.run(input,a,scenario);expect(changed.revisionHash).not.toBe(r.revisionHash);
  store.close();store=await openOperationsStore(dir);const restored=store.get(p.id,r.id)!;
  expect(restored).toEqual(r);expect(restored.project.name).toBe(p.name);expect(store.get('other-project',r.id)).toBeNull();
 });
 it('orders observations by observed time, ignores identical IDs and rolls back changed duplicate / invalid batches',()=>{
  const assetId=operationsInventory(p,a).assets[0].id;
  const latest:InfrastructureObservation={id:'new',assetId,metric:'powerKW',value:123,unit:'kW',observedAt:'2026-11-03T01:02:00Z',source:'manual-meter'};
  expect(store.observe(p,a,[latest])).toMatchObject({inserted:1});expect(store.observe(p,a,[latest])).toMatchObject({inserted:0,duplicates:1});
  store.observe(p,a,[{...latest,id:'older-uploaded-later',observedAt:'2026-11-03T01:01:00Z',value:90}]);expect(store.latest(p.id)[0].value).toBe(123);
  expect(()=>store.observe(p,a,[{...latest,id:'should-rollback'}, {...latest,value:456}])).toThrow('operations-observation-id-conflict');
  expect(store.observe(p,a,[{...latest,id:'should-rollback'}])).toMatchObject({inserted:1});
  expect(()=>store.observe(p,a,[{...latest,id:'invalid',unit:'W'}])).toThrow();expect(()=>store.observe(p,a,[{...latest,id:'alien',assetId:'not-in-design'}])).toThrow();
  expect(store.latest(p.id)[0].provenance).toBe('imported');
 });
 it('validates API project scope and returns usable saved runs',async()=>{
  const invalid=await app.inject({method:'POST',url:`/api/operations/${p.id}/runs`,payload:{project:{...p,id:'other'},scenario}});expect(invalid.statusCode).toBe(400);
  const r=await app.inject({method:'POST',url:`/api/operations/${p.id}/runs`,payload:{project:p,scenario}});expect(r.statusCode,r.body).toBe(200);const data=r.json();
  const replay=await app.inject({method:'GET',url:`/api/operations/${p.id}/runs/${data.id}`});expect(replay.json()).toEqual(data);
  const absent=await app.inject({method:'GET',url:`/api/operations/other/runs/${data.id}`});expect(absent.statusCode).toBe(404);
  const list=await app.inject({method:'GET',url:`/api/operations/${p.id}/runs`});expect(list.json().runs).toHaveLength(1);
 });
 it('keeps synthetic latest values and history separate from file observations, scoped and chronologically ordered',async()=>{
  const assetId=operationsInventory(p,a).assets[0].id;
  const base:InfrastructureObservation={id:'history-1',assetId,metric:'temperatureC',value:30,unit:'°C',observedAt:'2026-11-05T01:00:00Z',source:'manual-export'};
  const post=await app.inject({method:'POST',url:`/api/operations/${p.id}/observations`,payload:{project:p,observations:[base,{...base,id:'history-2',value:31,observedAt:'2026-11-05T02:00:00Z'},{...base,id:'history-demo',value:99,observedAt:'2026-11-05T03:00:00Z',dataKind:'synthetic'}]}});expect(post.statusCode,post.body).toBe(200);
  const latest=(await app.inject({method:'GET',url:`/api/operations/${p.id}/observations`})).json().observations;
  expect(latest.filter((o:{metric:string})=>o.metric==='temperatureC').map((o:{value:number;dataKind:string})=>[o.dataKind,o.value])).toEqual([['synthetic',99],['unspecified',31]]);
  const params=new URLSearchParams({assetId,metric:'temperatureC',from:'2026-11-05T00:00:00Z',to:'2026-11-05T04:00:00Z',limit:'1'});
  const url=`/api/operations/${p.id}/observations/history?${params}`;
  const short=(await app.inject({method:'GET',url})).json();expect(short.truncated).toBe(true);expect(short.observations.map((o:{value:number})=>o.value)).toEqual([31]);
  params.set('limit','50');const full=(await app.inject({method:'GET',url:`/api/operations/${p.id}/observations/history?${params}`})).json();expect(full.observations.map((o:{value:number})=>o.value)).toEqual([30,31]);
  params.set('dataKind','synthetic');expect((await app.inject({method:'GET',url:`/api/operations/${p.id}/observations/history?${params}`})).json().observations[0].value).toBe(99);
  expect((await app.inject({method:'GET',url:`/api/operations/other/observations/history?${params}`})).json().observations).toEqual([]);
  params.set('limit','999999');expect((await app.inject({method:'GET',url:`/api/operations/${p.id}/observations/history?${params}`})).statusCode).toBe(400);
  expect(()=>store.observe(p,a,[{...base,id:'kind-collision'}])).not.toThrow();expect(()=>store.observe(p,a,[{...base,id:'kind-collision',dataKind:'synthetic'}])).toThrow('operations-observation-id-conflict');
 });
 it('migrates a version-1 observations database without losing measurements or their duplicate semantics',async()=>{
  const path=join(dir,'migration'),assetId=operationsInventory(p,a).assets[0].id;
  let legacy=await openOperationsStore(path);
  const event={id:'legacy',assetId,metric:'socPct' as const,value:80,unit:'%',observedAt:'2026-11-05T00:00:00Z',source:'legacy-file'};
  legacy.observe(p,a,[event]);legacy.close();
  const db=new DatabaseSync(join(path,'.operations','operations.sqlite'));
  db.exec('DROP INDEX observations_history; ALTER TABLE observations DROP COLUMN data_kind; PRAGMA user_version=1;');db.close();
  legacy=await openOperationsStore(path);
  try{expect(legacy.latest(p.id)[0]).toMatchObject({...event,observedAt:new Date(event.observedAt).toISOString(),dataKind:'unspecified'});expect(legacy.observe(p,a,[event])).toMatchObject({inserted:0,duplicates:1});}finally{legacy.close();}
 });
 it('parents orphaned-hall equipment under site so SQLite foreign keys succeed',()=>{
  const orphan=structuredClone(p);
  orphan.equipment.push({...orphan.equipment[0],id:'eq-orphan',hallId:'missing-hall',tag:'ORPHAN-1'});
  const res=store.run(orphan,a,scenario);
  expect(res.id).toBeTruthy();
 });
});

it('persists imported equipment memory and Rx/Tx observations through the API',async()=>{
 const assetId='equipment:'+p.equipment[0].id,observations=[['memoryUsedGB','GB',1024],['memoryUtilizationPct','%',80],['rxGbps','Gb/s',420],['txGbps','Gb/s',390]].map(([metric,unit,value])=>({id:'resource-'+metric,assetId,metric,unit,value,observedAt:'2026-11-06T01:00:00Z',source:'operator-export'}));
 const response=await app.inject({method:'POST',url:`/api/operations/${p.id}/observations`,payload:{project:p,observations}});expect(response.statusCode,response.body).toBe(200);
 const latest=(await app.inject({method:'GET',url:`/api/operations/${p.id}/observations`})).json().observations.filter((o:{id:string})=>o.id.startsWith('resource-'));
 expect(latest).toHaveLength(4);expect(latest.every((o:{assetId:string;dataKind:string;provenance:string})=>o.assetId===assetId&&o.dataKind==='unspecified'&&o.provenance==='imported')).toBe(true);
});
