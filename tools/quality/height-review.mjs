import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { _electron as electron } from 'playwright';
import { createReferenceProject, findCatalogItem, inspectSceneGlb, verifyNativeField } from '../../packages/core/src/index.ts';

const {values}=parseArgs({options:{executable:{type:'string'},output:{type:'string',default:'_workspace/height-review'}}});
assert.ok(values.executable,'Pass --executable for the official Electron development runtime');
const output=resolve(values.output,new Date().toISOString().replace(/[:.]/g,'-')),data=resolve(output,'data/projects');
await mkdir(data,{recursive:true});
const project=createReferenceProject({pods:1,racksPerRow:1,calibrate:false}).project;
project.id='height-review'; project.name='Height budget acceptance';
Object.assign(project.halls[0],{raisedFloorHeight:.3,ceilingPlenumHeight:.4,verticals:{slabThicknessM:.3,upperSlabThicknessM:.3}});
await writeFile(resolve(data,`${project.id}.json`),JSON.stringify(project));
const env={...process.env,AIDC_DESKTOP_USER_DATA:resolve(output,'user-data'),AIDC_DATA_DIR:data,AIDC_SEED:'0'};delete env.ELECTRON_RUN_AS_NODE;
let desktop,page,native;const errors=[];
try{
  desktop=await electron.launch({executablePath:resolve(values.executable),args:[resolve('tools/release/desktop-main.cjs')],cwd:resolve('.'),env,timeout:60000});
  page=await desktop.firstWindow({timeout:60000});await page.waitForURL('http://127.0.0.1:*/**');
  const address=new URL(page.url()).origin;
  await page.evaluate(()=>localStorage.setItem('aidc:uiLocale','en'));await page.reload();
  page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.locator(`[data-home-recent="${project.id}"]`).click({timeout:45000});
  await page.locator('[data-nav-page="site"]').click();
  await page.locator('[data-hall-height]').waitFor();
  const heights=[];
  for(const structural of [3,4]){
    await page.locator('[data-structural-height]').fill(String(structural));await page.locator('[data-structural-height]').press('Tab');
    await page.locator('[data-height-derive]').click();
    const hall=await page.evaluate(()=>window.__aidcApp.getState().project.halls[0]);
    assert.equal(hall.clearHeight,structural-1);
    assert.equal(await page.locator('[data-height-equipment]').count(),structural===3?1:0);
    assert.equal(await page.locator('[data-height-services]').count(),1);
    await page.locator('[data-hall-height]').screenshot({path:resolve(output,`structural-${structural}m.png`)});
    heights.push(hall);
  }
  await page.locator('[data-nav-page="cooling"]').click();
  const cfd=page.locator('.section').filter({has:page.locator('[data-cfd-run]')});
  await cfd.getByRole('radio',{name:'0.5 m',exact:true}).click();
  await cfd.getByLabel('Max steps',{exact:true}).fill('600');await cfd.getByLabel('Max steps',{exact:true}).press('Tab');
  await page.locator('[data-cfd-run]').click();console.log('[height] Solving the actual 3 m clear-height / 0.4 m return-plenum case');
  await page.waitForFunction(()=>window.__aidcApp.getState().thermal.status==='done',null,{timeout:180000});
  await page.locator('[data-cfd-notes]').waitFor();
  await page.locator('[data-open-analysis]').click();
  await page.waitForFunction(()=>!document.querySelector('[data-native-open]')?.disabled);
  await page.locator('[data-native-open]').click({timeout:90000});
  await page.waitForFunction(()=>['ready','error'].includes(document.querySelector('[data-native-view]')?.getAttribute('data-native-phase')),null,{timeout:150000});
  const nativeError=await page.locator('[data-native-error]').count()?await page.locator('[data-native-error]').textContent():'';
  assert.equal(await page.locator('[data-native-view]').getAttribute('data-native-phase'),'ready',nativeError);
  const sessions=await page.request.get(`${address}/api/native-view`).then(r=>r.json()),session=sessions.active[0],dir=resolve(data,'.native-view',session.id);
  native=JSON.parse(await readFile(resolve(dir,'state.json'),'utf8'));
  const scene=inspectSceneGlb(await readFile(resolve(dir,'scene.glb')));
  const packet=await readFile(resolve(dir,'field.aidf')),field=await verifyNativeField(packet,native.field.field_sha256,native.sourceSha256);
  assert.equal(scene.review.project.bounds.height,3);assert.equal(field.data.grid.origin.z,0);
  const capturedProject=JSON.parse(field.header.inputsJSON).project,captured=capturedProject.halls[0];
  assert.equal(captured.clearHeight,3);assert.equal(captured.raisedFloorHeight,.3);assert.equal(captured.ceilingPlenumHeight,.4);
  assert.equal(native.field.execution,'GPU compute + resident state textures');assert.equal(native.field.diagnostic_readbacks,0);
  assert.ok(field.data.grid.nz*field.data.grid.cellSize<4);
  assert.equal(native.statistics.mesh_instances,scene.gltf.nodes.filter(n=>n.mesh!==undefined).length);
  assert.deepEqual(capturedProject.equipment,project.equipment,'Height edits changed the planning equipment');
  const envelopes=scene.gltf.nodes.filter(n=>n.extras?.aidcCollision).map(n=>n.extras.aidcCollision);
  const equipment=project.equipment.filter(e=>e.hallId===captured.id && findCatalogItem(e.catalogId) && !['switch','nic'].includes(findCatalogItem(e.catalogId).category));
  assert.equal(envelopes.length,equipment.length);
  for(const e of equipment){
    const box=envelopes.find(b=>b.equipmentId===e.id),dims=findCatalogItem(e.catalogId).dims;
    assert.ok(box,e.id);
    [dims.w,dims.h,dims.d].forEach((size,i)=>assert.ok(Math.abs(box.size[i]-size)<1e-5,`${e.id}: physical envelope resized`));
  }
  await writeFile(resolve(output,'low-ceiling-native.png'),await readFile(resolve(dir,'initial.png')));
  const numerical=await page.evaluate(()=>({grid:window.__aidcApp.getState().thermal.result.grid,metrics:window.__aidcApp.getState().thermal.result.metrics,warnings:window.__aidcApp.getState().thermal.result.warnings}));
  assert.ok(numerical.warnings.some(note=>note.includes('underfloor supply flow is not solved')));
  assert.ok(numerical.warnings.some(note=>note.includes('Vertical grid top')));
  await page.locator('[data-analysis-close]').click();
  await page.locator('[data-nav-page="site"]').click();
  await page.locator('[data-structural-height]').fill('5');await page.locator('[data-structural-height]').press('Tab');await page.locator('[data-height-derive]').click();
  assert.equal(await page.evaluate(()=>window.__aidcApp.getState().project.halls[0].clearHeight),4);
  assert.equal(await page.evaluate(()=>window.__aidcApp.getState().thermal.result),null);
  await page.locator('[data-hall-height]').screenshot({path:resolve(output,'clear-4m.png')});
  await new Promise(done=>setTimeout(done,600));
  const stale=JSON.parse(await readFile(resolve(dir,'state.json'),'utf8'));
  assert.equal(stale.phase,'stale');assert.equal(stale.field_visible,false);assert.equal(stale.field.paused,true);
  await desktop.close();desktop=undefined;
  assert.equal(JSON.parse(await readFile(resolve(dir,'state.json'),'utf8')).phase,'closed');
  assert.deepEqual(errors,[]);
  const report={passed:true,output,heights,native,numerical,staleHidden:true,errors,exampleInputsOnly:true};
  await writeFile(resolve(output,'height-review.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:true,output,nativeClearHeight:3,numericalTop:field.data.grid.nz*field.data.grid.cellSize}));
}catch(error){await page?.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});await writeFile(resolve(output,'failure.json'),JSON.stringify({error:String(error),errors,native},null,2));throw error;}
finally{await desktop?.close();}
