import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterAll,beforeAll,expect,it} from 'vitest';
import type {FastifyInstance} from 'fastify';
import {analyzeProject,createReferenceProject,captureScheduleBaseline,type Project} from '../../../packages/core/src/index.ts';
import {buildServer} from '../src/app.ts';
let dir:string,app:FastifyInstance;
const open=()=>buildServer({dataDir:dir,webDist:join(dir,'no-dist'),seed:false,logger:false});
beforeAll(async()=>{dir=await mkdtemp(join(tmpdir(),'aidc-planning-'));app=await open();});
afterAll(async()=>{await app?.close();await rm(dir,{recursive:true,force:true});});
it('persists optional reference/delivery settings, supply provenance, baselines and external changes across restart',async()=>{
  const created=await app.inject({method:'POST',url:'/api/projects',payload:{template:'nvidia-reference',pods:1,name:'Planning persistence'}});expect(created.statusCode).toBe(201);const p=created.json<Project>();p.planning={mode:'delivery',asOf:'2028-06-01',reservePct:10,supplyPolicy:'normal'};
  p.site.utility[0].status='confirmed';p.site.utility[0].source='Synthetic signed-load exercise';
  p.schedule.baseline=captureScheduleBaseline(analyzeProject(p).schedule,'2026-11-07T00:00:00Z');
  p.schedule.adjustments=[{id:'factory',taskId:'proc-xfmr',kind:'delivery',delayDays:30,reason:'Synthetic factory delay',source:'Test notice',recordedAt:'2026-11-07T00:00:00Z'}];
  const saved=await app.inject({method:'PUT',url:`/api/projects/${p.id}`,headers:{'if-match':'*'},payload:p});expect(saved.statusCode).toBe(200);
  await app.close();app=await open();
  const got=(await app.inject({method:'GET',url:`/api/projects/${p.id}`})).json<Project>();
  expect(got.planning).toEqual(p.planning);expect(got.site.utility[0]).toEqual(p.site.utility[0]);expect(got.schedule.adjustments).toEqual(p.schedule.adjustments);expect(got.schedule.baseline).toEqual(p.schedule.baseline);
});
it('rejects malformed planning inputs and leaves the saved project intact',async()=>{
  const p=createReferenceProject({pods:1}).project;
  const invalid=await app.inject({method:'PUT',url:`/api/projects/${p.id}`,headers:{'if-match':'*'},payload:{...p,planning:{mode:'delivery',reservePct:-1}}});
  expect(invalid.statusCode).toBe(400);
  expect((await app.inject({method:'GET',url:`/api/projects/${p.id}`})).statusCode).toBe(404);
});
