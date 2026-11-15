import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {cp,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';

const {values}=parseArgs({options:{engine:{type:'string'},blender:{type:'string'},channel:{type:'string',default:'chrome'},handoff:{type:'string'},field:{type:'string'},quality:{type:'string',default:'all'},'review-aa':{type:'string',default:'current'},'raw-format':{type:'string',default:'rgba'},fps:{type:'string',default:'30'},resume:{type:'boolean',default:false},output:{type:'string',default:'_workspace/motion-review'}}});
assert.ok(values.engine&&values.handoff,'Pass --engine and --handoff');assert.ok(['all','normal','high'].includes(values.quality));
const fps=Number(values.fps);assert.ok([30,60].includes(fps));
assert.ok(['rgba','png'].includes(values['raw-format']));
assert.ok(['current','taa','msaa4','fsr2'].includes(values['review-aa']));
const source=await readFile(resolve(values.handoff)),sha=createHash('sha256').update(source).digest('hex');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const fieldSha=values.field?hash(await readFile(resolve(values.field))):null;
assert.equal(source.toString('ascii',0,4),'glTF');
const gltf=JSON.parse(source.subarray(20,20+source.readUInt32LE(12)).toString('utf8'));
const recipe=gltf.nodes.find(n=>n.extras?.aidcReview)?.extras.aidcReview;assert.equal(recipe?.representation,'project-hall');
const {width,height}=recipe.output,output=values.resume?resolve(values.output):resolve(values.output,new Date().toISOString().replace(/[:.]/g,'-'));
const runtime=resolve(output,'runtime');
if(!values.resume){
await mkdir(resolve(runtime,'tests'),{recursive:true});
// An isolated code snapshot fixes the initial movie viewport. Never rewrite the working project.
for(const name of ['scripts','shaders'])await cp(resolve('engines/godot',name),resolve(runtime,name),{recursive:true}).catch(e=>{if(e.code!=='ENOENT')throw e;});
await cp(resolve('engines/godot/tests/fidelity_motion_review.gd'),resolve(runtime,'tests/fidelity_motion_review.gd'));
let config=await readFile(resolve('engines/godot/project.godot'),'utf8');
config=config.replace(/window\/size\/viewport_width=\d+/,`window/size/viewport_width=${width}`).replace(/window\/size\/viewport_height=\d+/,`window/size/viewport_height=${height}`);
config=config.replace('[display]',`[display]\nwindow/stretch/mode="viewport"\nwindow/size/window_width_override=1280\nwindow/size/window_height_override=${Math.round(1280*height/width)}`);
await writeFile(resolve(runtime,'project.godot'),config);
}
const reports=[];
for(const quality of values.quality==='all'?['normal','high']:[values.quality]){
  const directory=resolve(output,quality),raw=resolve(directory,'raw');
  if(!values.resume){
  await mkdir(raw,{recursive:true});
  const args=['--path',runtime,'--audio-driver','Dummy','--fixed-fps',String(fps),'--script','res://tests/fidelity_motion_review.gd','--',`--handoff=${resolve(values.handoff)}`,`--quality=${quality}`,`--clip-fps=${fps}`,`--review-aa=${values['review-aa']}`,`--raw-format=${values['raw-format']}`,`--output=${directory}`];
  if(values.field)args.push(`--field=${resolve(values.field)}`,'--flow-backend=gpu');
  console.log(`[motion] ${quality}: actual native lossless frames, ${width}x${height}, fixed ${fps} FPS`);
  let log='',timedOut=false;
  const exit=await new Promise((done,reject)=>{
    const child=spawn(resolve(values.engine),args,{windowsHide:true,stdio:['ignore','pipe','pipe']});
    const timer=setTimeout(()=>{timedOut=true;if(process.platform==='win32')spawn('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});else child.kill();},600000);
    const collect=chunk=>{const text=chunk.toString();log+=text;if(text.includes('AIDC motion frame'))process.stdout.write(text);};child.stdout.on('data',collect);child.stderr.on('data',collect);
    child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('close',code=>{clearTimeout(timer);done(code);});
  }).finally(()=>writeFile(resolve(directory,'runtime.log'),log));
  assert.ok(!timedOut,'Owned native movie job timed out');assert.equal(exit,0,log.slice(-5000));assert.ok(!/^SCRIPT ERROR:|^ERROR:/m.test(log),log.slice(-5000));
  }
  const report=JSON.parse(await readFile(resolve(directory,'motion-review.json'),'utf8'));assert.equal(report.passed,true);assert.equal(report.source_sha256,sha);
  assert.deepEqual(report.output_pixels,[width,height]);assert.equal(report.fps,fps);assert.equal(report.quality,quality);
  assert.equal(report.raw_format,values['raw-format']);assert.equal(report.antialiasing.review_override,values['review-aa']);
  assert.equal(report.field_after?.field_sha256??null,fieldSha,'Captured field differs from the supplied field');
  const files=(await readdir(raw)).filter(n=>n.endsWith('.'+values['raw-format'])).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  assert.equal(files.length,report.frames.length,'Capture did not produce the full sequence');
  for(const [i,name] of files.entries()){
    const png=await readFile(resolve(raw,name));
    if(values['raw-format']==='png'){assert.equal(png.readUInt32BE(0),0x89504e47);assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[width,height]);}else assert.equal(png.length,width*height*4);
    assert.equal(report.frames[i].file,`raw/${name}`);assert.equal(createHash('sha256').update(png).digest('hex'),report.frames[i].sha256);
    if(i)assert.equal(report.frames[i].engine_frame,report.frames[i-1].engine_frame+1,'A rendered frame was skipped');
  }
  if(reports.length){assert.deepEqual(report.frames.map(f=>f.camera),reports[0].report.frames.map(f=>f.camera),'Animated camera poses changed between quality modes');assert.deepEqual(report.geometry,reports[0].report.geometry);}
  const item={quality,directory,raw_files:files,report};reports.push(item);
  if(!values.resume)await writeFile(resolve(directory,'sequence.json'),JSON.stringify(item,null,2));
  console.log(JSON.stringify({quality,frames:report.frames.length,rawFrames:files.length,passed:true}));
}
async function stage(name,executable,args,directory){
  let log='',timedOut=false;
  const code=await new Promise((done,reject)=>{
    const child=spawn(executable,args,{windowsHide:true,stdio:['ignore','pipe','pipe']});
    const timer=setTimeout(()=>{timedOut=true;if(process.platform==='win32')spawn('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});else child.kill();},180000);
    const collect=chunk=>{const value=chunk.toString();log+=value;if(value.includes('[decode]')||value.includes('AIDC encoded'))process.stdout.write(value);};child.stdout.on('data',collect);child.stderr.on('data',collect);
    child.on('error',error=>{clearTimeout(timer);reject(error);});child.on('close',result=>{clearTimeout(timer);done(result);});
  }).finally(()=>writeFile(resolve(directory,name+(values.resume?'.resume-'+Date.now():'')+'.log'),log));
  assert.ok(!timedOut,`${name} timed out`);assert.equal(code,0,log.slice(-5000));
}
// Finish all GPU captures before encoding/playback; never compare profiles under competing jobs.
if(values.blender){
  for(const item of reports){
    const exists=async path=>readFile(path).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});
    const encodeReport=resolve(item.directory,'motion.encode.json'),playbackReport=resolve(item.directory,'decoded/playback.json');
    if(!(values.resume&&await exists(encodeReport)))await stage('encode',resolve(values.blender),['--background','--factory-startup','--python-exit-code','2','--python',resolve('tools/quality/encode-motion.py'),'--','--input',resolve(item.directory,'motion-review.json')],item.directory);
    const encoded=JSON.parse(await readFile(encodeReport,'utf8'));assert.equal(encoded.passed,true);assert.equal(encoded.source_sha256,sha);assert.deepEqual(encoded.output_pixels,[width,height]);assert.equal(encoded.frames,item.report.frames.length);assert.equal(encoded.fps,fps);
    assert.equal(encoded.sequence_sha256,hash(Buffer.from(JSON.stringify(item.report.frames.map(f=>f.sha256)))));assert.equal(hash(await readFile(encoded.output)),encoded.output_sha256);
    if(!(values.resume&&await exists(playbackReport)))await stage('decode',process.execPath,[resolve('tools/quality/motion-playback-review.mjs'),'--input',resolve(item.directory,'motion-review.json'),'--channel',values.channel],item.directory);
    item.encoded=JSON.parse(await readFile(resolve(item.directory,'motion.encode.json'),'utf8'));item.playback=JSON.parse(await readFile(resolve(item.directory,'decoded/playback.json'),'utf8'));
    assert.equal(item.encoded.passed,true);assert.equal(item.playback.passed,true);
    assert.equal(item.playback.video_sha256,encoded.output_sha256);assert.equal(item.playback.source_sha256,sha);
    for(const frame of item.playback.frames)assert.equal(hash(await readFile(resolve(item.directory,'decoded',frame.file))),frame.sha256);
  }
  await writeFile(resolve(output,'review.html'),`<!doctype html><meta charset="utf-8"><title>Native motion comparison</title><style>body{font:16px system-ui;background:#14191e;color:#edf2f6;margin:24px}main{display:grid;grid-template-columns:repeat(${reports.length},minmax(0,1fr));gap:16px}video,img{width:100%}a{color:#8ed2ff}button{padding:10px;margin-bottom:16px}</style><h1>Native motion comparison</h1><p>${width} × ${height} · ${fps} FPS offline sequence · 1.7 m eye height · scripted 1.4 m/s capsule-checked path.</p><p>Nominal video FPS is not native real-time performance. Identical source, camera poses and geometry; original PNGs and raw reports are retained.</p><button onclick="document.querySelectorAll('video').forEach(v=>{v.currentTime=0;v.play()})">Play from start</button><button onclick="document.querySelectorAll('video').forEach(v=>v.pause())">Pause</button><main>${reports.map(item=>`<section><h2>${item.quality}</h2><video controls muted playsinline src="${item.quality}/${item.encoded.file??'motion.mp4'}"></video><p><a href="${item.quality}/decoded/playback.json">Decode/pixel/playback evidence</a> · <a href="${item.quality}/motion-review.json">Native frame/camera evidence</a></p><p>Middle moving / settled native frames</p><img src="${item.quality}/witness/frame-${String(item.report.middle_frame).padStart(4,'0')}.png"><img src="${item.quality}/settled-0.png"></section>`).join('')}</main>`);
}
await writeFile(resolve(output,'review.json'),JSON.stringify({passed:true,resumed:values.resume,scope:values.blender?'native capture, encoding and actual decode/playback':'native lossless capture only',source_sha256:sha,output,reports},null,2));console.log(JSON.stringify({passed:true,output}));
