// Global runs cap: once more runs than the cap are stored across projects, the oldest are pruned on every new run and observation.
// Their samples have to go first — samples.run_id references runs(id), foreign keys are on and there is no cascade — otherwise
// the prune fails inside its transaction and, from then on, every run and observation import of the installation is rejected.
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterAll,beforeAll,expect,it} from 'vitest';
import type {FastifyInstance} from 'fastify';
import {DatabaseSync} from 'node:sqlite';
import {analyzeProject,createReferenceProject,operationsInventory,type InfrastructureObservation,type OperationsScenario} from '../../../packages/core/src/index.ts';
import {openOperationsStore,type OperationsStore} from '../src/operations.ts';
import {buildServer} from '../src/app.ts';

const CAP=1000,PER_PROJECT=100;
let dir:string,store:OperationsStore,reader:DatabaseSync,storeClosed=false;
const p=createReferenceProject({pods:1}).project,a=analyzeProject(p);
const projects=Array.from({length:11},(_,i)=>({...p,id:`cap-${i}`}));
const scenario:OperationsScenario={name:'Cap',durationMin:10,requestedITKW:1000,overheadKW:100,gridLimitKW:900,coolingLimitKW:1200,battery:{capacityKWh:0,maxChargeKW:0,maxDischargeKW:0,initialSoc:0,reserveSoc:0,efficiency:.95},events:[]};
const sql=(query:string)=>Number((reader.prepare(query).get() as {n:number}).n);
const count=(table:string)=>sql(`SELECT COUNT(*) AS n FROM ${table}`);
beforeAll(async()=>{
 dir=await mkdtemp(join(tmpdir(),'aidc-operations-cap-'));
 store=await openOperationsStore(dir);
 reader=new DatabaseSync(join(dir,'.operations','operations.sqlite'),{readOnly:true});
},120000);
afterAll(async()=>{reader.close();if(!storeClosed)store.close();await rm(dir,{recursive:true,force:true});});

it('keeps accepting runs and observations once the global cap is reached, pruning the oldest runs together with their samples',()=>{
 // ten full project histories fill the cap exactly (nothing to prune yet)
 for(const q of projects.slice(0,10))for(let i=0;i<PER_PROJECT;i++)store.run(q,a,scenario);
 expect(count('runs')).toBe(CAP);
 const samplesBefore=count('samples');
 // the next run takes the table over the cap: the oldest run is pruned on the spot
 const over=store.run(projects[10],a,scenario);
 expect(store.get(projects[10].id,over.id)?.id).toBe(over.id);
 expect(count('runs')).toBe(CAP);
 // so is one more with every further run, and nothing is left behind
 for(let i=0;i<20;i++)store.run(projects[10],a,scenario);
 expect(count('runs')).toBe(CAP);
 expect(sql('SELECT COUNT(*) AS n FROM samples WHERE run_id NOT IN (SELECT id FROM runs)')).toBe(0);
 expect(sql('SELECT COUNT(*) AS n FROM runs r WHERE NOT EXISTS (SELECT 1 FROM samples s WHERE s.run_id = r.id)')).toBe(0);
 // a run stores its samples again after a prune: the sample count follows the runs, not the history
 expect(count('samples')).toBe(samplesBefore);
 // an observation import prunes through the same path
 const assetId=operationsInventory(projects[10],a).assets[0].id;
 const observation:InfrastructureObservation={id:'after-cap',assetId,metric:'powerKW',value:123,unit:'kW',observedAt:'2026-11-03T01:02:00Z',source:'manual-meter'};
 expect(store.observe(projects[10],a,[observation])).toMatchObject({inserted:1});
 expect(count('runs')).toBe(CAP);
 expect(sql('SELECT COUNT(*) AS n FROM samples WHERE run_id NOT IN (SELECT id FROM runs)')).toBe(0);
 // the newest run survived every prune; the 21 pruned runs came from the oldest history (the first ten projects)
 expect(store.get(projects[10].id,over.id)).not.toBeNull();
 expect(sql("SELECT COUNT(*) AS n FROM runs WHERE project_id='cap-10'")).toBe(21);
 expect(sql("SELECT COUNT(*) AS n FROM runs WHERE project_id<>'cap-10'")).toBe(CAP-21);
},120000);

it('the routes keep working on a database at the cap',async()=>{
 store.close();storeClosed=true;
 const app:FastifyInstance=await buildServer({dataDir:dir,webDist:join(dir,'no-dist'),seed:false,logger:false});
 try{
  const run=await app.inject({method:'POST',url:`/api/operations/${projects[10].id}/runs`,payload:{project:projects[10],scenario}});
  expect(run.statusCode,run.body).toBe(200);
  const replay=await app.inject({method:'GET',url:`/api/operations/${projects[10].id}/runs/${run.json().id}`});
  expect(replay.statusCode,replay.body).toBe(200);
  expect(replay.json().result.samples.length).toBeGreaterThan(0);
  const assetId=operationsInventory(projects[10],a).assets[0].id;
  const observation:InfrastructureObservation={id:'route-after-cap',assetId,metric:'powerKW',value:123,unit:'kW',observedAt:'2026-11-03T01:02:00Z',source:'manual-meter'};
  const posted=await app.inject({method:'POST',url:`/api/operations/${projects[10].id}/observations`,payload:{project:projects[10],observations:[observation]}});
  expect(posted.statusCode,posted.body).toBe(200);
  expect(count('runs')).toBe(CAP);
  expect(sql('SELECT COUNT(*) AS n FROM samples WHERE run_id NOT IN (SELECT id FROM runs)')).toBe(0);
 }finally{await app.close();}
},120000);
