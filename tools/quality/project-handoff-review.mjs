import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {_electron as electron} from 'playwright';
import {analyzeProject,inspectSceneGlb,rackCableGroups,resolveCatalog} from '../../packages/core/src/index.ts';
import {networkServiceBand} from '../../apps/web/src/viewer/rackNetworkProfile.ts';

const {values}=parseArgs({options:{executable:{type:'string'},engine:{type:'string'},project:{type:'string'},output:{type:'string',default:'_workspace/project-handoff-review'}}});
assert.ok(values.executable&&values.engine&&values.project,'Pass --executable, --engine and --project');
const output=resolve(values.output,new Date().toISOString().replace(/[:.]/g,'-')),data=resolve(output,'data/projects'),project=JSON.parse(await readFile(resolve(values.project),'utf8'));
assert.match(project.id,/^[a-zA-Z0-9_-]+$/);await mkdir(data,{recursive:true});await writeFile(resolve(data,project.id+'.json'),JSON.stringify(project));
const env={...process.env,AIDC_DESKTOP_USER_DATA:resolve(output,'user-data'),AIDC_DATA_DIR:data,AIDC_SEED:'0',AIDC_GODOT_BIN:resolve(values.engine)};delete env.ELECTRON_RUN_AS_NODE;
let desktop,page;const errors=[];
try{
 desktop=await electron.launch({executablePath:resolve(values.executable),args:[resolve('tools/release/desktop-main.cjs')],cwd:resolve('.'),env,timeout:60000});
 page=await desktop.firstWindow({timeout:60000});await page.waitForURL('http://127.0.0.1:*/**');const address=new URL(page.url()).origin;
 await page.evaluate(()=>{localStorage.setItem('aidc:uiLocale','en');localStorage.setItem('aidc:graphics:v1',JSON.stringify({preset:'balanced',resolution:1,adaptive:false,detailed:false,ao:true,shadows:2048}));});await page.reload();
 page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.locator(`[data-home-recent="${project.id}"]`).click({timeout:45000});
  await page.locator('[data-home-open]').click();await page.locator('[data-open-analysis]').click();
 await page.waitForFunction(()=>!document.querySelector('[data-native-open]')?.disabled);await page.locator('[data-native-open]').click({timeout:90000});
 console.log('[project handoff] Preparing the actual native view without solving CFD');
 await page.waitForFunction(()=>document.querySelector('[data-native-error]')||['ready','error'].includes(document.querySelector('[data-native-view]')?.getAttribute('data-native-phase')),null,{timeout:180000});
 assert.equal(await page.locator('[data-native-view]').getAttribute('data-native-phase'),'ready',await page.locator('[data-native-error]').count()?await page.locator('[data-native-error]').textContent():'Native startup failed');
 const info=await page.request.get(`${address}/api/native-view`).then(r=>r.json());assert.equal(info.active.length,1);const session=info.active[0],directory=resolve(data,'.native-view',session.id);
 const native=JSON.parse(await readFile(resolve(directory,'state.json'),'utf8')),source=resolve(directory,'scene.glb'),bytes=await readFile(source),scene=inspectSceneGlb(bytes);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),session.sourceSha256);assert.equal(native.sourceSha256,session.sourceSha256);assert.equal(native.rendered,true);assert.ok(native.adapter);assert.equal(native.phase,'ready');
 assert.equal(native.statistics.mesh_instances,scene.gltf.nodes.filter(n=>n.mesh!==undefined).length);assert.ok(native.statistics.normal_mapped_materials>0);assert.ok(native.statistics.roughness_mapped_materials>0);
 const managedSwitches=scene.gltf.nodes.flatMap(n=>n.extras?.aidcManagedSwitchExterior?.devices??[]);
 for(const device of managedSwitches){assert.ok(device.ports.length>0);assert.equal(new Set(device.ports.map(p=>p.name)).size,device.ports.length);assert.ok(device.ports.every(p=>p.basis==='generic'));}
 const expectedIssues=new Map(),records=scene.gltf.nodes.map(n=>n.extras?.aidcCableGeometry).filter(Boolean);
 const catalog=resolveCatalog(project),equipment=new Map(project.equipment.map(e=>[e.id,e])),analysis=analyzeProject(project),networkCages=new Set();
 const renderedHall=scene.review.project?.hallId;assert.ok(project.halls.some(h=>h.id===renderedHall),'Missing rendered-hall identity');
 const sourceGroups=rackCableGroups(project,analysis,renderedHall,{detail:true,portsOnly:true,limit:65536}).groups,cageKey=g=>JSON.stringify([g.rackId,g.socketPoint,g.termination.form]),sourceCages=new Map();
 for(const g of sourceGroups){const key=cageKey(g),cage=sourceCages.get(key)??{localKeys:new Set(),nonLocal:false};if(g.localConnectionKey)cage.localKeys.add(g.localConnectionKey);if(g.routing!=='local')cage.nonLocal=true;sourceCages.set(key,cage);}
 const sharedConnections=new Set();for(const cage of sourceCages.values())if(cage.nonLocal||cage.localKeys.size>1)for(const key of cage.localKeys)sharedConnections.add(key);
 for(const g of sourceGroups){const rack=equipment.get(g.rackId),item=rack&&catalog.items.get(rack.catalogId);if(item&&networkServiceBand(item)&&g.deviceEnvelope&&(g.routing!=='local'||sharedConnections.has(g.localConnectionKey)))networkCages.add(cageKey(g));}
 const actualNetworkRoutes=records.reduce((sum,r)=>sum+(r.networkRouteCount??0),0);assert.equal(actualNetworkRoutes,networkCages.size,'Missing/duplicated structured network-grid cords');
 for(const r of records){assert.ok(Number.isInteger(r.reservedLocalCordCount)&&r.reservedLocalCordCount>=0&&r.reservedLocalCordCount<=r.localCordCount);assert.ok(Number.isInteger(r.localRouteFailures)&&r.localRouteFailures>=0&&r.localRouteFailures<=r.reservedLocalCordCount);}
 for(const r of records)if(r.networkRouteCount){const band=networkServiceBand(catalog.items.get(equipment.get(r.rackId).catalogId));assert.equal(r.managerPacking,'source-row-grid');assert.equal(r.serviceFan,'elliptic-source-grid');assert.equal(r.roofRouting,'concentric-side-grid');assert.ok(Math.abs(r.managerWidthM-band.widthM)<1e-12);assert.ok(Number.isInteger(r.networkRouteFailures)&&r.networkRouteFailures>=0&&r.networkRouteFailures<=r.networkRouteCount);}
 const entries=scene.gltf.nodes.map(n=>n.extras?.aidcNetworkCableEntries).filter(Boolean);if(actualNetworkRoutes)assert.ok(entries.length>0,'Missing actual roof-entry geometry metadata');for(const entry of entries){assert.equal(entry.schema,'aidc.network-cable-entries/1');assert.equal(entry.roofPlateWidthM,.470);}
 for(const r of records)for(const issue of r.portSpeedIssues??[]){const value={rackId:r.rackId,...issue};expectedIssues.set(JSON.stringify([value.rackId,value.port,value.linkGbps,value.portGbps]),value);}
 assert.deepEqual(native.port_speed_issues,[...expectedIssues.values()]);
 const expectedCollectors=new Map();for(const r of records){assert.ok(Array.isArray(r.unresolvedLocalCollectors));assert.equal(r.unresolvedLocalCollectorCount,r.unresolvedLocalCollectors.length);for(const e of r.unresolvedLocalCollectors){assert.equal(e.reason,'shared-cage-breakout');assert.equal(e.handoff,'unbound-representative-route');assert.ok(e.connectionKeys.length>0);const value={rackId:r.rackId,port:e.port,connectionKeys:[...e.connectionKeys].sort(),reason:e.reason,handoff:e.handoff};expectedCollectors.set(JSON.stringify(value),value);}}
 assert.deepEqual(native.unresolved_local_collectors,[...expectedCollectors.values()]);
 const trayRecords=new Map();for(const node of scene.gltf.nodes){const record=node.extras?.aidcTrayRouting;if(!record)continue;if(trayRecords.has(record.hallId))assert.deepEqual(trayRecords.get(record.hallId),record);trayRecords.set(record.hallId,record);}
 const expectedTrays={paths:0,registeredPaths:0,fallbackPaths:0,sampledStrands:0,failures:[]};for(const hallId of [...trayRecords.keys()].sort()){const record=trayRecords.get(hallId);assert.equal(record.paths,record.registeredPaths+record.fallbackPaths);assert.equal(record.failures.length,record.fallbackPaths);for(const key of ['paths','registeredPaths','fallbackPaths','sampledStrands'])expectedTrays[key]+=record[key];expectedTrays.failures.push(...record.failures.map(f=>({hallId,runId:f.runId,reason:f.reason})));}
 assert.deepEqual(native.tray_routing,expectedTrays);
 const image=await readFile(resolve(directory,'initial.png'));assert.deepEqual([image.readUInt32BE(16),image.readUInt32BE(20)],[scene.review.output.width,scene.review.output.height]);
 await writeFile(resolve(output,'native.png'),image);await page.screenshot({path:resolve(output,'desktop.png')});
 await desktop.close();desktop=undefined;const closed=JSON.parse(await readFile(resolve(directory,'state.json'),'utf8'));assert.equal(closed.phase,'closed');assert.equal(closed.sourceSha256,session.sourceSha256);assert.deepEqual(errors,[]);
 const sum=k=>records.reduce((total,r)=>total+(r[k]??0),0),report={passed:true,scope:'Actual project/native handoff only. No CFD solve, cable-clearance pass, image equivalence or performance acceptance is implied.',source,sourceSha256:session.sourceSha256,sourceProject:resolve(values.project),output,native,closed,errors,routingAcceptance:'not-established',routingDiagnostics:{networkRoutes:actualNetworkRoutes,networkRouteFailures:sum('networkRouteFailures'),roofEntryPrototypeNodes:entries.length,reservedLocalCords:sum('reservedLocalCordCount'),localRouteFailures:sum('localRouteFailures'),roofOverflows:sum('roofOverflows'),serviceOverflows:sum('serviceOverflows'),unresolvedLocalConnections:sum('unresolvedLocalConnectionCount'),unresolvedLocalCollectors:[...expectedCollectors.values()],portSpeedIssues:[...expectedIssues.values()]}};
 await writeFile(resolve(output,'project-handoff-review.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:true,source,sourceSha256:session.sourceSha256,instances:native.statistics.mesh_instances,diagnostics:report.routingDiagnostics,output}));
}catch(error){await page?.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});await writeFile(resolve(output,'failure.json'),JSON.stringify({error:String(error),errors},null,2));throw error;}
finally{await desktop?.close();}
