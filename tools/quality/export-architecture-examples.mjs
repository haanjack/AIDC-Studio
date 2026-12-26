// Usage: npm run examples:architecture -- <new directory>
// Generate the scale examples and the two DeepSeek comparisons from the app's presets.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  analyzeControlledPdComparison, analyzeProject, buildCableSchedule, buildSwitchUnits,
  autoSizeHall, saveScalableUnit, scalableUnitDraft, scalableUnitLayout, tagScalableUnits,
  analyzeHydraulics, createGpuExampleProject, defaultInferenceWorkload, findGpuExample, summarizeCableSchedule, validateProjectFile,
} from '@aidc/core';

const destination = process.argv[2];
if (!destination) throw new Error('Choose a new output directory for the project files.');
await mkdir(destination);

async function save(id, project, gpus) {
  const json = JSON.stringify({ ...project, id }, null, 2) + '\n';
  const loaded = validateProjectFile(JSON.parse(json));
  assert.ok(loaded.project, id + ' failed to import at ' + loaded.field);
  const p = loaded.project;
  const analysis = analyzeProject(p);
  const loop = analyzeHydraulics(p, p.halls[0].id);
  assert.ok(loop.converged, id + ' hydraulic solve did not converge');
  assert.deepEqual(loop.warnings, [], id + ' hydraulic warnings');
  assert.equal(analysis.summary.gpus, gpus, id);
  const cables = summarizeCableSchedule(buildCableSchedule(p, analysis), buildSwitchUnits(p, analysis));
  assert.equal(analysis.network.unconnectedLinks, 0, id);
  assert.equal(cables.unresolvedEnds, 0, id);
  assert.equal(cables.overflowPorts, 0, id);
  await writeFile(join(destination, id + '.aidc.json'), json, { flag: 'wx' });
  return analysis;
}

for (const id of ['mi355x-amd', 'helios-mi455x']) {
  // The guide compares single Helios racks and pods, not multi-pod extension limits.
  const sizes = id === 'helios-mi455x' ? [72, 216, 1008] : findGpuExample(id).sizes;
  for (const gpus of sizes) await save(id + '-' + gpus, createGpuExampleProject(id, gpus), gpus);
}

for (const id of ['mi355x', 'mi355x-amd']) {
  const project = createGpuExampleProject(id, 512);
  const prefix = id === 'mi355x' ? 'rail' : 'chassis';
  const workload = defaultInferenceWorkload('study', 96 / 512);
  assert.equal(workload.presetId, 'deepseek-r1');
  project.workloads = [workload];
  const parallelism = (tp, ep) => ({ tp, ep, pp: 1, cp: 1, expertMapping: 'shared' });
  Object.assign(workload.inference, {
    requestsPerSec: 64, inputTokens: 3072, outputTokens: 1024, cachedPrefixTokens: 1536,
    ttftSloMs: 1500, tpotSloMs: 40, disaggregated: true, parallelism: parallelism(8, 8),
  });
  for (const [tp, ep, prefillReplicas, decodeReplicas] of [[8, 8, 5, 3], [4, 1, 3, 2]]) {
    project.name = 'MI355X · DeepSeek-R1 · ' + prefix + ' · TP' + tp + ' EP' + ep;
    Object.assign(workload.inference, {
      prefillParallelism: parallelism(tp, ep), decodeParallelism: parallelism(tp, ep),
      prefillReplicas, decodeReplicas,
    });
    const name = prefix + '-tp' + tp + '-ep' + ep;
    const result = (await save(name, project, 512)).workloads[0];
    assert.equal(result.details.placedPoolGpus, tp * (prefillReplicas + decodeReplicas));
    console.log(name, result.outputTokensPerSec, 'tok/s,', result.avgPowerKW.toFixed(2), 'kW');
    if (tp === 8) {
      const sweep = analyzeControlledPdComparison(project, workload, 512);
      await writeFile(join(destination, prefix + '-comparison.json'), JSON.stringify(sweep, null, 2) + '\n');
    }
  }
}

// The fault film uses four 32-node units. A single 1,024-GPU
// design has a different leaf budget, even with identical 400G switches.
const rail = createGpuExampleProject('mi355x', 512);
const hallId = rail.halls[0].id;
const unit = { ...scalableUnitDraft(rail, hallId), name: 'MI355X 256 GPU SU', computeRacks: 4, count: 4 };
const layout = scalableUnitLayout(rail, unit);
saveScalableUnit(rail, unit);
const sized = autoSizeHall(rail, hallId, {
  ...layout, templateId: unit.templateId, crahCatalogId: rail.cooling.crahCatalogId,
  marginM: 1, podsPerWave: 2, autoSize: true, rightSize: true, budgets: 'fit',
  crahStrategy: 'perimeter', crahWalls: 'auto', servicesZone: 'row-ends', reserveServicePositions: false,
  grid: { auto: false, orientation: 'x', columns: 2 },
});
assert.ok(sized.ok);
tagScalableUnits(rail, hallId);
// The new layout uses the same four-rack water loops as the reference SUs.
const reference = createGpuExampleProject('mi355x-amd', 1024);
rail.cooling.tcsDesignVelocityMs = reference.cooling.tcsDesignVelocityMs;
rail.cooling.hydraulics.pumpSpeedPct = reference.cooling.hydraulics.pumpSpeedPct;
rail.notes = rail.notes.map(note => note.id === 'reference-hydraulic-basis'
  ? reference.notes.find(n => n.id === note.id) : note);
rail.name = 'AMD Instinct MI355X · 1,024 GPU · 4 SUs';
rail.description = '400G Rail planning study · 4 SUs, 32 hosts each';
rail.notes = rail.notes.filter(note => note.id !== 'gpu-example-basis');
rail.workloads = [{
  id: 'wl-pretrain-405b', name: 'LLM Pre-training — 405B dense', kind: 'llm-pretrain', gpuShare: 1,
  model: { name: 'Dense-405B', paramsB: 405, activeParamsB: 405, layers: 126, hiddenSize: 16384, seqLen: 8192 },
  training: {
    tokensB: 15000, globalBatchTokensM: 16, precision: 'fp8', tp: 8, pp: 8, ep: 1,
    activationRecompute: true, activationRecomputeMode: 'selective',
    checkpointEveryMin: 30, checkpointDurationS: 90, mtbfHoursPerGpu: 50000,
  },
  durationDays: 60,
}];
rail.network.trafficWorkloadId = rail.workloads[0].id;
const { network } = await save('rail-1024', rail, 1024);
const fabric = network.fabrics.find(f => f.name.startsWith('Scale-out'));
assert.deepEqual(fabric.tiers.map(t => t.switches), [32, 10]);
assert.equal(fabric.tiers[0].uplinks, 38);
