import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

export async function inspectPreviewHandoff({desktop,page,output,mode,processId,readNative,markNativeStale,analysis,source}){
 const devtools=await page.context().newCDPSession(page);await devtools.send('Emulation.setFocusEmulationEnabled',{enabled:false});
 // getAllWindows() order changes when our blank focus target is created. Bind
 // this check to the actual app page, including later what-if sessions.
 const appWindow=await desktop.browserWindow(page),mainWindowId=await appWindow.evaluate(win=>win.id);await appWindow.dispose();
 const focusLog=[];
 const fields=()=>page.evaluate(async()=>{
  const r=window.__aidcApp.getState().thermal.completed.result;
  return Promise.all([r.temperature,r.velocity,r.solid,r.blockedFaces.x,r.blockedFaces.y,r.blockedFaces.z].map(async a=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a)),n=>n.toString(16).padStart(2,'0')).join('')));
 });
 const snapshot=()=>page.evaluate(async()=>{
  const s=window.__viewerStatus,canvas=document.querySelector('.v3d-pane canvas');
  const url=canvas.toDataURL('image/png'),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url))),n=>n.toString(16).padStart(2,'0')).join('');
  return {frames:s.frames,flowElapsed:s.flowElapsed,flowCount:s.flowCount,pending:s.glbPending,glError:s.glError,suspended:s.suspended??false,reason:s.suspendReason??'',frameloop:window.__aidcFrameGate?.frameloop(),queuedFrames:window.__aidcFrameGate?.queuedFrames(),focused:document.hasFocus(),visibility:document.visibilityState,camera:window.__aidcApp.getState().viewerApi.getCameraPose(),imageSha256:hash,imagePixels:[canvas.width,canvas.height],now:performance.now()};
 });
 const focus=async value=>{
  await desktop.evaluate(async({BrowserWindow},{value,id})=>{
   const win=BrowserWindow.fromId(id);
   if(value){if(win.isMinimized())win.restore();win.show();win.focus();return;}
   // Windows can keep the foreground window after blur() alone. Focus a separate,
   // owned blank test window; never synthesize document focus/visibility events.
   if(!globalThis.__aidcPreviewFocusTarget||globalThis.__aidcPreviewFocusTarget.isDestroyed()){
    const target=new BrowserWindow({width:320,height:180,title:'AIDC preview focus check',show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true}});
    globalThis.__aidcPreviewFocusTarget=target;await target.loadURL('data:text/html,<title>AIDC preview focus check</title><p>Checking background preview rendering.</p>');
   }
   globalThis.__aidcPreviewFocusTarget.show();globalThis.__aidcPreviewFocusTarget.focus();
  },{value,id:mainWindowId});
  await page.waitForTimeout(150);
  focusLog.push({requested:value,window:await desktop.evaluate(({BrowserWindow},id)=>{const w=BrowserWindow.fromId(id);return {id:w.id,url:w.webContents.getURL(),focused:w.isFocused(),visible:w.isVisible(),webFocused:w.webContents.isFocused()};},mainWindowId),document:await page.evaluate(()=>({focused:document.hasFocus(),visibility:document.visibilityState}))});
  await writeFile(resolve(output,'preview-focus.json'),JSON.stringify(focusLog,null,2));
  await page.waitForFunction(value=>document.hasFocus()===value,value,{timeout:10000});
 };
 const sample=async(label,focused)=>{
  await focus(focused);await page.waitForTimeout(500);const before=await snapshot();await page.waitForTimeout(1800);const after=await snapshot();
  return {label,before,after,frames:after.frames-before.frames,flowAdvance:after.flowElapsed-before.flowElapsed,wallSeconds:(after.now-before.now)/1000};
 };
 const nativeBefore=await readNative(),beforeFields=await fields();const samples=[];
 samples.push(await sample('focused-before',true));samples.push(await sample('native-background',false));
 const beforeResume=samples.at(-1).after;await focus(true);await page.waitForFunction(frames=>window.__viewerStatus.frames>frames,beforeResume.frames);const firstResume=await snapshot();
 samples.push(await sample('focused-after',true));
 let minimized,reexport;
 if(mode==='verify'){
  await writeFile(resolve(output,'preview-transition-samples.json'),JSON.stringify(samples,null,2));
  await desktop.evaluate(({BrowserWindow},id)=>BrowserWindow.fromId(id).minimize(),mainWindowId);
  await writeFile(resolve(output,'preview-minimized.json'),JSON.stringify(await snapshot(),null,2));
  // This Electron automation runtime reports document.visibilityState='visible' even
  // after a real minimize/hide. Check the owned window and actual render loop separately.
  // R3F's loop can still drain an already queued frame after frameloop changes
  // to 'never'. Its React status flag alone precedes the final preserved frame.
  // Begin the strict frozen-interval check only after the actual queue is empty.
  await page.waitForFunction(()=>window.__viewerStatus.suspended&&window.__aidcFrameGate.frameloop()==='never'&&window.__aidcFrameGate.queuedFrames()===0,null,{polling:100,timeout:10000});
  const windowState=await desktop.evaluate(({BrowserWindow},id)=>{const w=BrowserWindow.fromId(id);return {minimized:w.isMinimized(),visible:w.isVisible()};},mainWindowId);
  const before=await snapshot();await page.waitForTimeout(1200);const after=await snapshot();minimized={window:windowState,before,after};
  await focus(true);await page.waitForFunction(()=>window.__aidcFrameGate.frameloop()==='always');
  await focus(false);await page.waitForFunction(()=>window.__viewerStatus.suspended);
  reexport=await page.evaluate(async({analysis,source})=>{
   const initial=window.__viewerStatus.frames,observations=[];
   const observe=()=>observations.push({frames:window.__viewerStatus.frames,suspended:window.__viewerStatus.suspended,frameloop:window.__aidcFrameGate.frameloop(),focused:document.hasFocus()});
   const timer=setInterval(observe,25);observe();
   try{
    const bytes=await window.__aidcApp.getState().viewerApi.exportGlb({native:true,analysis});observe();
    const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
    const json=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,new DataView(bytes).getUint32(12,true))));
    const review=json.nodes.find(n=>n.extras?.aidcReview)?.extras.aidcReview;
    return {byteLength:bytes.byteLength,sha256,sourceByteIdentical:sha256===source.sha256,meshes:json.meshes.length,materials:json.materials.length,images:json.images.length,detailed:review?.quality.detailed,renderedUnfocused:observations.some(s=>!s.focused&&!s.suspended&&s.frameloop==='always'&&s.frames>initial),observations:observations.length};
   }finally{clearInterval(timer);}
  },{analysis,source});
  await page.waitForFunction(()=>window.__viewerStatus.suspended&&window.__viewerStatus.glbPending===0&&window.__aidcFrameGate.queuedFrames()===0);
  reexport.restored=await snapshot();
 }
 // state.json is a lifecycle acknowledgement, not continuously refreshed telemetry.
 // The real stale command publishes a new native field summary without GPU readbacks.
 await markNativeStale();let nativeAfter;
 for(const deadline=Date.now()+10000;Date.now()<deadline;){nativeAfter=await readNative();if(nativeAfter.phase==='stale')break;await new Promise(resolve=>setTimeout(resolve,100));}
 let stalePreview;
 if(mode==='verify'){
  await page.waitForFunction(frames=>!window.__viewerStatus.suspended&&window.__viewerStatus.frames>frames,reexport.restored.frames,{polling:100,timeout:10000});stalePreview=await snapshot();await focus(true);
 }
 const afterFields=await fields();
 const checks={native_alive:true,focused_frames:samples[0].frames>0&&samples[2].frames>0,live_flow:samples[0].after.flowCount>0,field_arrays:JSON.stringify(beforeFields)===JSON.stringify(afterFields),no_gl_errors:samples.every(s=>s.after.glError===0),resume_flow_bounded:firstResume.flowElapsed-beforeResume.flowElapsed<=(firstResume.now-beforeResume.now)/1000+.15};
 try{process.kill(processId,0);}catch{checks.native_alive=false;}
 checks.native_field_progress=nativeAfter.field.elapsed_seconds>nativeBefore.field.elapsed_seconds&&nativeAfter.field.execution==='GPU compute + resident state textures'&&nativeAfter.field.diagnostic_readbacks===0;
 checks.native_stale_ack=nativeAfter.phase==='stale'&&nativeAfter.field.paused&&!nativeAfter.field_visible;
 if(mode==='verify'){
  const background=samples[1];checks.background_stopped=background.frames===0&&background.before.frameloop==='never'&&background.after.frameloop==='never';
  checks.background_flow_stopped=background.flowAdvance===0;checks.frozen_image=background.before.imageSha256===background.after.imageSha256;
  checks.suspended_status=background.after.suspended&&['native','hidden'].includes(background.after.reason);checks.camera_preserved=JSON.stringify(background.before.camera)===JSON.stringify(background.after.camera);
  checks.minimized_stopped=minimized.window.minimized&&!minimized.window.visible&&minimized.before.queuedFrames===0&&minimized.after.queuedFrames===0&&minimized.before.frames===minimized.after.frames&&minimized.before.flowElapsed===minimized.after.flowElapsed&&minimized.after.frameloop==='never';
  checks.minimized_image_preserved=minimized.before.imageSha256===minimized.after.imageSha256;
  checks.background_export=reexport.renderedUnfocused&&reexport.detailed&&reexport.meshes===source.meshes&&reexport.materials===source.materials&&reexport.images===source.images;
  checks.export_restored=reexport.restored.frameloop==='never'&&reexport.restored.queuedFrames===0&&reexport.restored.reason==='native'&&reexport.restored.glError===0&&JSON.stringify(reexport.restored.camera)===JSON.stringify(background.after.camera);
  checks.stale_preview_resumed=stalePreview.frameloop==='always'&&!stalePreview.suspended&&!stalePreview.focused;
 }
 const report={passed:Object.values(checks).every(Boolean),mode,checks,mainWindowId,pageUrl:page.url(),samples,firstResume,minimized,reexport,stalePreview,nativeField:{before:nativeBefore.field,after:nativeAfter.field,scope:'Ready acknowledgement to actual stale acknowledgement; no continuous telemetry or per-interval GPU timing.'},fieldHashes:beforeFields,focusTarget:'Owned blank Electron window; native process remains live. No OS Alt-Tab simulation.',visibilityScope:'Real window minimization is verified separately. This automation runtime keeps document.visibilityState visible; the hidden-document branch is not observed here.'};
 await writeFile(resolve(output,'preview-handoff.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({previewHandoff:report.passed,mode,frames:samples.map(s=>s.frames),flowAdvances:samples.map(s=>s.flowAdvance)}));assert.equal(report.passed,true,JSON.stringify(checks));return report;
}
