import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';
import JSZip from 'jszip';
import {inspectSceneGlb} from '../../packages/core/src/index.ts';

const {values}=parseArgs({options:{url:{type:'string',default:'http://127.0.0.1:5179'},channel:{type:'string'},cooling:{type:'string',default:'all'},output:{type:'string',default:'_workspace/server-service-review'}}});
assert.ok(['all','liquid','air'].includes(values.cooling));
const output=resolve(values.output,new Date().toISOString().replace(/[:.]/g,'-')),origin=new URL(values.url).origin;
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(values.channel?{channel:values.channel}:{})}),cases=[];
try{
 for(const cooling of values.cooling==='all'?['liquid','air']:[values.cooling]){
  const dir=resolve(output,cooling);await mkdir(dir,{recursive:true});
  const page=await browser.newPage({viewport:{width:1700,height:1100}}),errors=[],external=[];
  // This review is confined to our local app. Reference-video playback is a separate gate.
  await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==origin&&!['data:','blob:'].includes(url.protocol)){external.push(url.origin);return route.abort();}return route.continue();});
  page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.addInitScript(()=>localStorage.setItem('aidc:uiLocale','en'));
  await page.goto(`${origin}/asset-lab.html?cooling=${cooling}&view=serverRear`);
  await page.waitForFunction(()=>/^[1-9]/.test(document.querySelector('[data-lab-stats]')?.textContent??''));
  assert.equal(await page.locator('[data-lab-compare]').isChecked(),false);assert.equal(await page.locator('[data-lab-reference-player] iframe').count(),0);
  await page.waitForTimeout(1000);
  const download=page.waitForEvent('download',{timeout:120000});await page.locator('[data-lab-handoff]').click();
  const zipPath=resolve(dir,'handoff.zip');await(await download).saveAs(zipPath);
  const zip=await JSZip.loadAsync(await readFile(zipPath)),scene=await zip.file('scene.glb').async('nodebuffer'),png=await zip.file('browser.png').async('nodebuffer'),manifest=JSON.parse(await zip.file('handoff.json').async('string'));
  const inspected=inspectSceneGlb(scene),review=inspected.review;
  assert.equal(createHash('sha256').update(scene).digest('hex'),manifest.scene.sha256);assert.deepEqual(review,manifest.review);
  assert.equal(review.view,'serverRear');assert.equal(review.quality.detailed,true);assert.equal(review.referenceServer.cooling,cooling);
  assert.equal(review.referenceServer.units,cooling==='liquid'?4:10);assert.equal(review.referenceServer.nodesPerRack,cooling==='liquid'?8:4);
  assert.equal(inspected.gltf.nodes.some(n=>n.extras?.aidcGpuModule),false);
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[review.output.width,review.output.height]);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  await writeFile(resolve(dir,'scene.glb'),scene);await writeFile(resolve(dir,'browser.png'),png);await writeFile(resolve(dir,'handoff.json'),JSON.stringify(manifest,null,2));
  cases.push({cooling,manifest:resolve(dir,'handoff.json'),sha256:manifest.scene.sha256,reference:review.referenceServer,output:review.output,meshes:inspected.gltf.meshes.length,materials:inspected.gltf.materials.length,images:inspected.gltf.images.length,errors,external});
  console.log(JSON.stringify(cases.at(-1)));await page.close();
 }
 await writeFile(resolve(output,'server-service-review.json'),JSON.stringify({passed:true,output,cases,scope:'Local asset handoff only. Native GPU rendering must be checked separately; reference videos were not opened.'},null,2));
}finally{await browser.close();}
