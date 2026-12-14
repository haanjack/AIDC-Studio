import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import { operationsInventory, resolveCatalog, simulateOperations, validateObservations, validateObservationHistory, validateProjectFile, withCatalog, type ObservationHistory, type OperationsInventory, type OperationsRun, type OperationsResult, type OperationsScenario, type Project, type ProjectAnalysis, type StoredObservation } from '../../../packages/core/src/index.ts';
import { projectCatalogImageErrors } from './catalogStore.ts';
import { isProjectLike, isValidId } from './storage.ts';
import { headerString, lockManagerFor, routedPath } from './locks.ts';
import type { RouteContext } from './app.ts';

function canonical(value:unknown):string {
 if(Array.isArray(value))return '['+value.map(v=>canonical(v)).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}';
 return JSON.stringify(value)??'null';
}
const hash=(v:unknown)=>createHash('sha256').update(canonical(v)).digest('hex');
export type StoredOperationsRun=OperationsRun;
const MAX_RUNS_PER_PROJECT = 100;
const MAX_OBSERVATIONS_PER_PROJECT = 50_000;
const MAX_UNREFERENCED_REVISIONS_PER_PROJECT = 20;
const MAX_GLOBAL_RUNS = 1_000;
const MAX_GLOBAL_OBSERVATIONS = 250_000;
const MAX_GLOBAL_UNREFERENCED_REVISIONS = 200;

export class OperationsStore {
 constructor(private db:DatabaseSync) {
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS design_revisions(project_id TEXT NOT NULL, hash TEXT NOT NULL, project_json TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(project_id,hash));
    CREATE TABLE IF NOT EXISTS assets(project_id TEXT NOT NULL, revision_hash TEXT NOT NULL, id TEXT NOT NULL, data_json TEXT NOT NULL, PRIMARY KEY(project_id,revision_hash,id), FOREIGN KEY(project_id,revision_hash) REFERENCES design_revisions(project_id,hash));
    CREATE TABLE IF NOT EXISTS relationships(project_id TEXT NOT NULL, revision_hash TEXT NOT NULL, id TEXT NOT NULL, from_id TEXT NOT NULL, to_id TEXT NOT NULL, data_json TEXT NOT NULL, PRIMARY KEY(project_id,revision_hash,id), FOREIGN KEY(project_id,revision_hash,from_id) REFERENCES assets(project_id,revision_hash,id), FOREIGN KEY(project_id,revision_hash,to_id) REFERENCES assets(project_id,revision_hash,id));
    CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, project_id TEXT NOT NULL, revision_hash TEXT NOT NULL, input_hash TEXT NOT NULL, created_at TEXT NOT NULL, name TEXT NOT NULL, solver_version TEXT NOT NULL, scenario_json TEXT NOT NULL, summary_json TEXT NOT NULL, provenance TEXT NOT NULL CHECK(provenance='simulated'), FOREIGN KEY(project_id,revision_hash) REFERENCES design_revisions(project_id,hash));
    CREATE INDEX IF NOT EXISTS runs_project ON runs(project_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS samples(run_id TEXT NOT NULL REFERENCES runs(id), minute INTEGER NOT NULL, data_json TEXT NOT NULL, PRIMARY KEY(run_id,minute));
    CREATE TABLE IF NOT EXISTS observations(project_id TEXT NOT NULL, event_id TEXT NOT NULL, revision_hash TEXT NOT NULL, asset_id TEXT NOT NULL, metric TEXT NOT NULL, value REAL NOT NULL, unit TEXT NOT NULL, observed_at TEXT NOT NULL, source TEXT NOT NULL, received_at TEXT NOT NULL, provenance TEXT NOT NULL CHECK(provenance='imported'), PRIMARY KEY(project_id,event_id), FOREIGN KEY(project_id,revision_hash,asset_id) REFERENCES assets(project_id,revision_hash,id));
    CREATE INDEX IF NOT EXISTS observations_latest ON observations(project_id,asset_id,metric,observed_at DESC);
    `);
  const columns=db.prepare('PRAGMA table_info(observations)').all();
  if(!columns.some(c=>c.name==='data_kind'))db.exec("ALTER TABLE observations ADD COLUMN data_kind TEXT NOT NULL DEFAULT 'unspecified' CHECK(data_kind IN ('unspecified','synthetic'))");
  db.exec('CREATE INDEX IF NOT EXISTS observations_history ON observations(project_id,asset_id,metric,data_kind,observed_at DESC); PRAGMA user_version=2;');
 }
 private atomic<T>(f:()=>T):T {this.db.exec('BEGIN IMMEDIATE');try{const r=f();this.db.exec('COMMIT');return r;}catch(e){this.db.exec('ROLLBACK');throw e;}}
 private revision(p:Project,inventory:OperationsInventory):string {
  const h=hash(p),exists=this.db.prepare('SELECT 1 FROM design_revisions WHERE project_id=? AND hash=?').get(p.id,h);if(exists)return h;
  this.db.prepare('INSERT INTO design_revisions VALUES(?,?,?,?)').run(p.id,h,JSON.stringify(p),new Date().toISOString());
  const asset=this.db.prepare('INSERT INTO assets VALUES(?,?,?,?)'),rel=this.db.prepare('INSERT INTO relationships VALUES(?,?,?,?,?,?)');
  for(const a of inventory.assets)asset.run(p.id,h,a.id,JSON.stringify(a));
  for(const r of inventory.relationships)rel.run(p.id,h,r.id,r.from,r.to,JSON.stringify(r));
  return h;
 }
 private pruneProject(projectId:string) {
  const staleRuns=this.db.prepare('SELECT id FROM runs WHERE project_id=? ORDER BY created_at DESC,id DESC LIMIT -1 OFFSET ?').all(projectId,MAX_RUNS_PER_PROJECT) as {id:string}[];
  if(staleRuns.length){
   const delSamples=this.db.prepare('DELETE FROM samples WHERE run_id=?');
   const delRun=this.db.prepare('DELETE FROM runs WHERE id=?');
   for(const r of staleRuns){delSamples.run(r.id);delRun.run(r.id);}
  }
  this.db.prepare(`DELETE FROM observations WHERE project_id=? AND event_id IN (SELECT event_id FROM observations WHERE project_id=? ORDER BY observed_at DESC,received_at DESC,event_id DESC LIMIT -1 OFFSET ?)`).run(projectId,projectId,MAX_OBSERVATIONS_PER_PROJECT);
  const staleRevs=this.db.prepare(`SELECT hash FROM design_revisions d WHERE project_id=? AND NOT EXISTS(SELECT 1 FROM runs r WHERE r.project_id=d.project_id AND r.revision_hash=d.hash) AND NOT EXISTS(SELECT 1 FROM observations o WHERE o.project_id=d.project_id AND o.revision_hash=d.hash) ORDER BY created_at DESC LIMIT -1 OFFSET ?`).all(projectId,MAX_UNREFERENCED_REVISIONS_PER_PROJECT) as {hash:string}[];
  if(staleRevs.length){
   const delRel=this.db.prepare('DELETE FROM relationships WHERE project_id=? AND revision_hash=?');
   const delAsset=this.db.prepare('DELETE FROM assets WHERE project_id=? AND revision_hash=?');
   const delRev=this.db.prepare('DELETE FROM design_revisions WHERE project_id=? AND hash=?');
   for(const r of staleRevs){delRel.run(projectId,r.hash);delAsset.run(projectId,r.hash);delRev.run(projectId,r.hash);}
  }
  // Global database caps prevent unbounded SQLite growth across synthetic projectId values. Runs go with their samples
  // (samples.run_id references runs(id) without cascade): deleting the runs alone fails the foreign key check and rolls back
  // the whole transaction — including the new run —, which locked every later run and observation import out.
  const staleGlobalRuns=this.db.prepare('SELECT id FROM runs ORDER BY created_at DESC,id DESC LIMIT -1 OFFSET ?').all(MAX_GLOBAL_RUNS) as {id:string}[];
  if(staleGlobalRuns.length){
   const delSamples=this.db.prepare('DELETE FROM samples WHERE run_id=?');
   const delRun=this.db.prepare('DELETE FROM runs WHERE id=?');
   for(const r of staleGlobalRuns){delSamples.run(r.id);delRun.run(r.id);}
  }
  this.db.prepare(`DELETE FROM observations WHERE rowid IN (SELECT rowid FROM observations ORDER BY observed_at DESC,received_at DESC,event_id DESC LIMIT -1 OFFSET ?)`).run(MAX_GLOBAL_OBSERVATIONS);
  const globalStale=this.db.prepare(`SELECT project_id,hash FROM design_revisions d WHERE NOT EXISTS(SELECT 1 FROM runs r WHERE r.project_id=d.project_id AND r.revision_hash=d.hash) AND NOT EXISTS(SELECT 1 FROM observations o WHERE o.project_id=d.project_id AND o.revision_hash=d.hash) ORDER BY created_at DESC LIMIT -1 OFFSET ?`).all(MAX_GLOBAL_UNREFERENCED_REVISIONS) as {project_id:string;hash:string}[];
  if(globalStale.length){
   const delRel=this.db.prepare('DELETE FROM relationships WHERE project_id=? AND revision_hash=?');
   const delAsset=this.db.prepare('DELETE FROM assets WHERE project_id=? AND revision_hash=?');
   const delRev=this.db.prepare('DELETE FROM design_revisions WHERE project_id=? AND hash=?');
   for(const r of globalStale){delRel.run(r.project_id,r.hash);delAsset.run(r.project_id,r.hash);delRev.run(r.project_id,r.hash);}
  }
 }
 run(p:Project,a:ProjectAnalysis,scenario:OperationsScenario):StoredOperationsRun {
  const result=simulateOperations(scenario),inventory=operationsInventory(p,a),id=randomUUID(),createdAt=new Date().toISOString();
  return this.atomic(()=>{
   const revisionHash=this.revision(p,inventory),inputHash=hash({revisionHash,scenario:result.scenario,solverVersion:result.solverVersion});
   this.db.prepare('INSERT INTO runs VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,p.id,revisionHash,inputHash,createdAt,scenario.name,result.solverVersion,JSON.stringify(result.scenario),JSON.stringify(result.summary),'simulated');
   const sample=this.db.prepare('INSERT INTO samples VALUES(?,?,?)');for(const s of result.samples)sample.run(id,s.minute,JSON.stringify(s));
   this.pruneProject(p.id);
   return {id,projectId:p.id,revisionHash,inputHash,createdAt,project:structuredClone(p),result};
  });
 }
 list(projectId:string) {
  return this.db.prepare('SELECT id,revision_hash AS revisionHash,input_hash AS inputHash,created_at AS createdAt,name,solver_version AS solverVersion,summary_json FROM runs WHERE project_id=? ORDER BY created_at DESC,id DESC LIMIT 50').all(projectId).map(row=>{const {summary_json,...rest}=row;return {...rest,summary:JSON.parse(summary_json as string),provenance:'simulated' as const};});
 }
 get(projectId:string,id:string):StoredOperationsRun|null {
  const row=this.db.prepare('SELECT * FROM runs WHERE project_id=? AND id=?').get(projectId,id);if(!row)return null;
  const samples=this.db.prepare('SELECT data_json FROM samples WHERE run_id=? ORDER BY minute').all(id).map(s=>JSON.parse(s.data_json as string));
  const snapshot=this.db.prepare('SELECT project_json FROM design_revisions WHERE project_id=? AND hash=?').get(projectId,String(row.revision_hash))!;
  return {id,projectId,project:JSON.parse(snapshot.project_json as string),revisionHash:String(row.revision_hash),inputHash:String(row.input_hash),createdAt:String(row.created_at),result:{solverVersion:row.solver_version as OperationsResult['solverVersion'],provenance:'simulated',scenario:JSON.parse(row.scenario_json as string),summary:JSON.parse(row.summary_json as string),samples}};
 }
 observe(p:Project,a:ProjectAnalysis,value:unknown) {
  const inventory=operationsInventory(p,a),observations=validateObservations(value,inventory);
  return this.atomic(()=>{
   const revisionHash=this.revision(p,inventory);let inserted=0;
   const find=this.db.prepare('SELECT asset_id,metric,value,unit,observed_at,source,data_kind FROM observations WHERE project_id=? AND event_id=?');
   const insert=this.db.prepare('INSERT INTO observations(project_id,event_id,revision_hash,asset_id,metric,value,unit,observed_at,source,received_at,provenance,data_kind) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
   for(const o of observations){const prev=find.get(p.id,o.id);if(prev){if(canonical(prev)!==canonical({asset_id:o.assetId,metric:o.metric,value:o.value,unit:o.unit,observed_at:o.observedAt,source:o.source,data_kind:o.dataKind}))throw new Error('operations-observation-id-conflict');continue;}
    insert.run(p.id,o.id,revisionHash,o.assetId,o.metric,o.value,o.unit,o.observedAt,o.source,new Date().toISOString(),'imported',o.dataKind!);inserted++;}
   if(inserted>0)this.pruneProject(p.id);
   return {inserted,duplicates:observations.length-inserted,revisionHash};
  });
 }
 latest(projectId:string) {
  return this.db.prepare(`SELECT event_id AS id,asset_id AS assetId,metric,value,unit,observed_at AS observedAt,source,received_at AS receivedAt,provenance,data_kind AS dataKind FROM (SELECT *,ROW_NUMBER() OVER(PARTITION BY asset_id,metric,data_kind ORDER BY observed_at DESC,received_at DESC,event_id DESC) AS rn FROM observations WHERE project_id=?) WHERE rn=1 ORDER BY asset_id,metric,data_kind LIMIT 5001`).all(projectId) as unknown as StoredObservation[];
 }
 history(projectId:string,value:unknown):ObservationHistory {
  const q=validateObservationHistory(value);
  const rows=this.db.prepare(`SELECT event_id AS id,asset_id AS assetId,metric,value,unit,observed_at AS observedAt,source,received_at AS receivedAt,provenance,data_kind AS dataKind FROM observations WHERE project_id=? AND asset_id=? AND metric=? AND data_kind=? AND observed_at>=? AND observed_at<=? ORDER BY observed_at DESC,received_at DESC,event_id DESC LIMIT ?`).all(projectId,q.assetId,q.metric,q.dataKind,q.from,q.to,q.limit+1) as unknown as StoredObservation[];
  return {observations:rows.slice(0,q.limit).reverse(),truncated:rows.length>q.limit};
 }
 close(){this.db.close();}
}
/** Loaded only when needed, so existing server functions still run on older Node installations. */
export async function openOperationsStore(dataDir:string):Promise<OperationsStore> {
 const {DatabaseSync}=await import('node:sqlite');const dir=join(dataDir,'.operations');mkdirSync(dir,{recursive:true,mode:0o700});
 const path=join(dir,'operations.sqlite');const db=new DatabaseSync(path);try{chmodSync(path,0o600);return new OperationsStore(db);}catch(e){db.close();throw e;}
}
export async function registerOperationsRoutes(app:FastifyInstance,ctx:RouteContext) {
 let pending:Promise<OperationsStore>|undefined;
 const store=()=>pending??=openOperationsStore(ctx.dataDir).catch(e=>{pending=undefined;throw e;});
 app.addHook('onClose',async()=>{if(pending)await pending.then(s=>s.close(),()=>undefined);});
 const idOf=(req:{params:unknown})=>(req.params as {projectId:string}).projectId;
 app.addHook('preHandler',async(req,reply)=>{if(routedPath(req).startsWith('/api/operations/')){const id=idOf(req);if(!id||!isValidId(id))return reply.code(400).send({error:'operations-project-id'});}});
 const analyze=async(value:unknown,projectId:string)=>{if(!isProjectLike(value)||value.id!==projectId)throw new Error('operations-project');const checked=validateProjectFile(value);if('field' in checked)throw new Error(`operations-project:${checked.field}`);const imgErrs=projectCatalogImageErrors(checked.project);if(imgErrs.length)throw new Error(imgErrs[0]);const a=await ctx.analyze(checked.project);if(!a.ok)throw new Error(a.message);return {project:checked.project,analysis:a.analysis};};
 const failure=(reply:{code:(s:number)=>{send:(v:unknown)=>unknown}},e:unknown)=>{const error=e instanceof Error?e.message:String(e);return reply.code(error.includes('node:sqlite')||error.includes('No such built-in')?503:error==='operations-observation-id-conflict'?409:400).send({error});};
 const locks=lockManagerFor(app);
 app.post('/api/operations/:projectId/runs',{bodyLimit:8*1024*1024},async(req,reply)=>{
  const allowed=locks.allowsWrite(idOf(req),headerString(req.headers['x-aidc-lock']));
  if(!allowed.ok)return reply.code(423).send({error:`project is being edited by ${allowed.lock.holder}`,lock:allowed.lock});
  try{const body=req.body as {project:unknown;scenario:OperationsScenario};const {project,analysis}=await analyze(body?.project,idOf(req));const ops=await store();return withCatalog(resolveCatalog(project,ctx.library),()=>ops.run(project,analysis,body.scenario));}catch(e){return failure(reply,e);}
 });
 app.get('/api/operations/:projectId/runs',async(req,reply)=>{try{return {runs:(await store()).list(idOf(req))};}catch(e){return failure(reply,e);}});
 app.get('/api/operations/:projectId/runs/:id',async(req,reply)=>{try{const r=(await store()).get(idOf(req),(req.params as {id:string}).id);return r??reply.code(404).send({error:'operations-run-missing'});}catch(e){return failure(reply,e);}});
 app.post('/api/operations/:projectId/observations',{bodyLimit:8*1024*1024},async(req,reply)=>{
  const allowed=locks.allowsWrite(idOf(req),headerString(req.headers['x-aidc-lock']));
  if(!allowed.ok)return reply.code(423).send({error:`project is being edited by ${allowed.lock.holder}`,lock:allowed.lock});
  try{const b=req.body as {project:unknown;observations:unknown};const {project,analysis}=await analyze(b?.project,idOf(req));const ops=await store();return withCatalog(resolveCatalog(project,ctx.library),()=>ops.observe(project,analysis,b.observations));}catch(e){return failure(reply,e);}
 });
 app.get('/api/operations/:projectId/observations',async(req,reply)=>{try{const observations=(await store()).latest(idOf(req));return {observations:observations.slice(0,5000),truncated:observations.length>5000};}catch(e){return failure(reply,e);}});
 app.get('/api/operations/:projectId/observations/history',async(req,reply)=>{try{return (await store()).history(idOf(req),req.query);}catch(e){return failure(reply,e);}});
}
