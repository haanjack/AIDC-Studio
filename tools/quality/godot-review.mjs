import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';

// Godot's JSON writer may shorten IEEE-754 decimal tails. Preserve every key/ID/string;
// permit only numeric serialization noise, separately from the actual float32 pose checks.
function metadataEqual(actual,expected){
  if(typeof expected==='number'){
    assert.equal(typeof actual,'number');assert.ok(Math.abs(actual-expected)<=Math.max(1,Math.abs(expected))*1e-12);return;
  }
  if(expected&&typeof expected==='object'){
    assert.equal(Array.isArray(actual),Array.isArray(expected));assert.deepEqual(Object.keys(actual).sort(),Object.keys(expected).sort());
    for(const key of Object.keys(expected))metadataEqual(actual[key],expected[key]);
  }else assert.equal(actual,expected);
}

const { values } = parseArgs({ options: { engine: { type: 'string' }, handoff: { type: 'string' }, matrix: {type:'boolean',default:false}, quality: { type: 'string', default: 'all' }, gi:{type:'string',default:'auto'},ssr:{type:'string',default:'auto'},ssil:{type:'string',default:'auto'},'gi-cache':{type:'string'},'gi-subdivisions':{type:'string',default:'128'},'light-gain':{type:'string',default:'1'},'light-model':{type:'string',default:'auto'},'render-scale':{type:'string',default:'1'},'mesh-lod':{type:'string',default:'adaptive'},'tone-map':{type:'string',default:'auto'},'exposure-ev':{type:'string',default:'0'},driver: { type: 'string' }, output: { type: 'string', default: '_workspace/godot-review' } } });
for (const effect of ['ssr','ssil']) assert.ok(['auto','on','off'].includes(values[effect]), `Invalid --${effect} mode`);
assert.ok(values.engine && values.handoff, 'Pass --engine <Godot executable> --handoff <handoff.json>');
assert.ok(['normal', 'high', 'all'].includes(values.quality));
assert.ok(['adaptive','full'].includes(values['mesh-lod']));
assert.ok(['auto','ambient','sdfgi','voxel'].includes(values.gi));
assert.ok([64,128,256].includes(Number(values['gi-subdivisions'])));
assert.ok(Number(values['light-gain'])>=.25&&Number(values['light-gain'])<=8);
assert.ok(['auto','spot','area'].includes(values['light-model']));
assert.ok(['auto','agx','aces'].includes(values['tone-map']));
assert.ok(Number.isFinite(Number(values['exposure-ev']))&&Number(values['exposure-ev'])>=-2&&Number(values['exposure-ev'])<=2);
assert.ok([.5,.75,1,1.25].includes(Number(values['render-scale'])));
assert.ok(!values.driver || ['vulkan', 'd3d12', 'opengl3'].includes(values.driver));
const engine = resolve(values.engine), handoffPath = resolve(values.handoff), direct = handoffPath.toLowerCase().endsWith('.glb');
let manifest = direct ? null : JSON.parse(await readFile(handoffPath, 'utf8'));
const source = await readFile(direct ? handoffPath : resolve(dirname(handoffPath), manifest.scene.file));
const gltf = JSON.parse(source.subarray(20, 20 + source.readUInt32LE(12)).toString('utf8'));
if (direct) manifest = { scene: { sha256: createHash('sha256').update(source).digest('hex') }, review: gltf.nodes.find(node => node.extras?.aidcReview)?.extras.aidcReview };
assert.ok(manifest.review, 'Source GLB must include its actual camera/output recipe');
const codes = gltf.nodes.find(node => node.extras?.aidcCableColors)?.extras.aidcCableColors.codes;
const expectedColors = codes ? Object.fromEntries(Object.entries(codes).map(([role, code]) => [role, { color: code.color, meaning: code.meaning }])) : {};
const expectedJackets = new Map();
for (const node of gltf.nodes) {
  const role=node.extras?.aidcCableRole, color=node.extras?.aidcCableJacket?.color;
  if (!role || !color || node.mesh===undefined) continue;
  for (const primitive of gltf.meshes[node.mesh].primitives) expectedJackets.set(JSON.stringify([role,primitive.material]),color);
}
const output = resolve(values.output, new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(output, { recursive: true });
const reports = [];
const jobs = values.matrix ? [{quality:'normal',driver:values.driver,tag:'normal'},{quality:'high',driver:values.driver,tag:'high'},{quality:'high',driver:'opengl3',tag:'compatibility'}] : (values.quality === 'all' ? ['normal','high'] : [values.quality]).map(quality=>({quality,driver:values.driver,tag:quality}));
const testedDrivers = new Set();
for (const job of jobs) {
const {quality,driver,tag} = job;
// MultiMesh's dummy/headless backend does not retain its instance matrices. Test the real
// rendering backend before measurements; a dummy renderer cannot validate this invariant.
if (!testedDrivers.has(driver ?? 'default')) {
  let log = '';
  const exit = await new Promise((done, reject) => {
    const args = ['--path', resolve('engines/godot'), '--resolution', '320x180', '--audio-driver', 'Dummy', '--script', 'res://tests/fidelity_batching_test.gd'];
    if (driver) args.push('--rendering-driver', driver);
    if (driver === 'opengl3') args.push('--rendering-method', 'gl_compatibility');
    const child = spawn(engine, args, { windowsHide: true, stdio: ['ignore','pipe','pipe'] });
    const timeout = setTimeout(() => { child.kill(); reject(new Error('Native batching test timed out')); }, 30_000);
    child.stdout.on('data', bytes => { log += bytes.toString(); }); child.stderr.on('data', bytes => { log += bytes.toString(); });
    child.on('error', error => { clearTimeout(timeout); reject(error); }); child.on('exit', code => { clearTimeout(timeout); done(code); });
  });
  await writeFile(resolve(output, `batching-test-${driver ?? 'default'}.log`), log);
  assert.equal(exit, 0, log); assert.ok(!/^SCRIPT ERROR:|^ERROR:/m.test(log), log);
  assert.match(log, /"passed":true/);
  testedDrivers.add(driver ?? 'default');
}
  const capture = resolve(output, `${tag}.png`);
  const args = ['--path', resolve('engines/godot'), '--scene', 'res://fidelity.tscn', '--audio-driver', 'Dummy', '--quit-after', '10000'];
  if (driver) args.push('--rendering-driver', driver);
  if (driver === 'opengl3') args.push('--rendering-method', 'gl_compatibility');
  args.push('--', `--handoff=${handoffPath}`, `--quality=${quality}`, `--capture=${capture}`,`--gi=${values.gi}`,`--gi-subdivisions=${values['gi-subdivisions']}`);
  if(values['gi-cache'])args.push(`--gi-cache=${resolve(values['gi-cache'])}`);
  args.push(`--light-gain=${values['light-gain']}`);
  args.push(`--ssr=${values.ssr}`,`--ssil=${values.ssil}`);
  args.push(`--light-model=${values['light-model']}`);
  args.push(`--render-scale=${values['render-scale']}`);
  args.push(`--mesh-lod=${values['mesh-lod']}`);
  args.push(`--tone-map=${values['tone-map']}`,`--exposure-ev=${values['exposure-ev']}`);
  console.log(`[godot] Actual desktop ${quality} render started`);
  let log = '';
  const exit = await new Promise((done, reject) => {
    const child = spawn(engine, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const timeout = setTimeout(() => { child.kill(); reject(new Error(`Godot ${quality} capture exceeded 240 seconds`)); }, 240_000);
    const collect = bytes => { log += bytes.toString(); if (log.length > 4_000_000) log = log.slice(-4_000_000); };
    child.stdout.on('data', collect); child.stderr.on('data', collect);
    child.on('error', error => { clearTimeout(timeout); reject(error); });
    child.on('exit', code => { clearTimeout(timeout); done(code); });
  }).finally(async () => { await writeFile(resolve(output, `${tag}.log`), log); });
  assert.equal(exit, 0, log.slice(-5000));
  assert.ok(!/^SCRIPT ERROR:|^ERROR:/m.test(log), log.slice(-5000));
  const report = JSON.parse(await readFile(resolve(output, `${tag}.render.json`), 'utf8'));
  const png = await readFile(capture);
  assert.equal(report.rendered, true); assert.notEqual(report.display_driver, 'headless');
  assert.equal(report.source_sha256, manifest.scene.sha256);
  assert.deepEqual(report.cable_color_codes, expectedColors, 'Native colour convention differs from source');
  if (gltf.nodes.some(node => node.extras?.aidcCableRole)) assert.ok(report.cable_materials.length > 0, 'Coded cable materials were not inspected');
  for (const material of report.cable_materials) {
    const hex = expectedJackets.get(JSON.stringify([material.role,material.material_index])) ?? expectedColors[material.role]?.color;
    assert.ok(hex, 'Cable material has no matching convention');
    const expected = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
    for (let axis = 0; axis < 3; axis++) assert.ok(Math.abs(material.albedo_srgb[axis] - expected[axis]) < 1e-4, `Native jacket colour differs for ${material.role}`);
  }
  assert.equal(png.readUInt32BE(0), 0x89504e47);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [report.width, report.height]);
  assert.deepEqual([report.width, report.height], [manifest.review.output.width, manifest.review.output.height]);
  for (let axis = 0; axis < 3; axis++) assert.ok(Math.abs(report.camera.position[axis] - manifest.review.camera.position[axis]) < 1e-5);
  const camera = manifest.review.camera, direction = camera.target.map((value, i) => value - camera.position[i]), length = Math.hypot(...direction);
  for (let axis = 0; axis < 3; axis++) assert.ok(Math.abs(report.camera.forward[axis] - direction[axis] / length) < 1e-5);
  assert.ok(Math.abs(report.camera.vertical_fov_deg - camera.verticalFovDeg) < 1e-5);
  if (camera.nearM !== undefined) assert.ok(Math.abs(report.camera.near_m - camera.nearM) < 1e-5);
  if (camera.farM !== undefined) assert.ok(Math.abs(report.camera.far_m - camera.farM) < 1e-3);
  if (manifest.review.project) assert.deepEqual(report.project, manifest.review.project);
  if (manifest.review.referenceServer) assert.deepEqual(report.reference_server,manifest.review.referenceServer);
  const rig=gltf.nodes.find(node=>node.extras?.aidcLighting)?.extras.aidcLighting;
  if(rig){
    metadataEqual(report.lighting,rig);assert.equal(report.resolved_lights.length,rig.lights.length);
    for(const [i,spec] of rig.lights.entries()){
      const actual=report.resolved_lights[i],aim=spec.target?spec.target.map((v,j)=>v-spec.position[j]):[0,-1,0],size=Math.hypot(...aim);
      const unit=v=>v.map(x=>x/Math.hypot(...v)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
      const forward=unit(aim),preferred=spec.up??(Math.abs(forward[1])>.99?[0,0,-1]:[0,1,0]),right=unit(cross(forward,preferred)),up=cross(right,forward);
      for(let axis=0;axis<3;axis++){
        assert.ok(Math.abs(actual.position[axis]-spec.position[axis])<Math.max(1,Math.abs(spec.position[axis]))*1e-6);
        assert.ok(Math.abs(actual.direction[axis]-aim[axis]/size)<1e-5,'Native luminaire does not aim at the exported target');
        assert.ok(Math.abs(actual.right[axis]-right[axis])<1e-5,'Native light width axis differs from fixture');
        assert.ok(Math.abs(actual.up[axis]-up[axis])<1e-5,'Native light roll differs from fixture');
      }
      const energy=(actual.type==='area'?(spec.areaEnergy??spec.energy):spec.energy)*Number(values['light-gain']);
      assert.ok(Math.abs(actual.energy-energy)<Math.max(1,energy)*1e-6);
      if(actual.type==='area')[spec.widthM,spec.depthM].forEach((dimension,axis)=>assert.ok(Math.abs(actual.size[axis]-dimension)<Math.max(1,dimension)*1e-6));
    }
  }
  assert.equal(report.features.gi_requested,values.gi);
  assert.equal(report.features.requested_profile,quality);
  assert.deepEqual(report.features.render_effect_modes, {ssr: values.ssr, ssil: values.ssil});
  for (const effect of ['ssr','ssil']) {
    assert.equal(report.features[effect], report.features.renderer === 'forward_plus' &&
      (values[effect] === 'on' || (values[effect] === 'auto' && quality === 'high')));
  }
  assert.equal(report.features.geometry_detail,values['mesh-lod']);
  assert.equal(report.features.display.requested,values['tone-map']);
  assert.equal(report.features.display.exposure_ev,Number(values['exposure-ev']));
  assert.equal(report.features.display.effective,report.features.renderer==='forward_plus'?(values['tone-map']==='auto'?'agx':values['tone-map']):'aces');
  assert.equal(report.features.mesh_lod_threshold_px,values['mesh-lod']==='full'?0:quality==='high'?1:2);
  assert.equal(report.resolution.render_scale,Number(values['render-scale']));
  assert.equal(report.resolution.filter,'bilinear');
  assert.equal(report.features.light_model_requested,values['light-model']);
  assert.equal(report.features.area_lights,report.resolved_lights.filter(light=>light.type==='area').length);
  if(report.features.renderer!=='forward_plus'||values['light-model']==='spot'||(values['light-model']==='auto'&&quality==='normal'))assert.equal(report.features.area_lights,0);
  assert.equal(report.light_gain,Number(values['light-gain']));
  if(report.features.renderer==='forward_plus'&&values.gi==='voxel'){
    assert.equal(report.features.voxelgi,true);assert.equal(report.features.sdfgi,false);
    assert.ok(['baked','hit'].includes(report.gi_cache.state));assert.ok(report.gi_cache.data_bytes>0);
    assert.equal(createHash('sha256').update(await readFile(report.gi_cache.resource)).digest('hex'),report.gi_cache.resource_sha256);
  }else if(report.features.renderer!=='forward_plus'||values.gi==='ambient'){
    assert.equal(report.features.voxelgi,false);assert.equal(report.features.sdfgi,false);
  }
  assert.ok(report.statistics.normal_mapped_materials > 0 && report.statistics.roughness_mapped_materials > 0);
  assert.equal(report.statistics.mesh_instances, gltf.nodes.filter(node => node.mesh !== undefined).length, 'Physical mesh instances were lost during native import/batching');
  assert.equal(report.statistics.equipment_identity_nodes, gltf.nodes.filter(node => node.extras?.equipmentId).length, 'Equipment identity metadata was lost during import');
  assert.ok(report.image_luminance.mean > .005 && report.image_luminance.max - report.image_luminance.min > .02, 'Blank renderer image');
  assert.ok(report.timing.samples >= 120 && report.timing.frame_mean_ms > 0);
  if (report.features.renderer === 'forward_plus') assert.ok(report.timing.gpu_mean_ms > 0, 'No measured GPU work');
  reports.push(report);
  console.log(JSON.stringify({ quality, tag, adapter: report.adapter, renderer: report.features.renderer, fallback: report.features.fallback,gi:report.features.gi_effective,cache:report.gi_cache.state,gpuMs: report.timing.gpu_mean_ms, frameMs: report.timing.frame_mean_ms, image: capture }));
}
await writeFile(resolve(output, 'godot-review.json'), JSON.stringify({ output, reports }, null, 2));
console.log(`[godot] Acceptance evidence: ${output}`);
