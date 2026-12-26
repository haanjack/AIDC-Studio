// Rebuild every shipped GPU example from its own SU settings using the automatic
// grid. Uses only in-memory copies. Run with npm run quality:su.
import assert from 'node:assert/strict';
import {
  GPU_EXAMPLES, analyzeProject, analyzeHydraulics, autoSizeHall, createGpuExampleProject, findCatalogItem, saveScalableUnit,
  scalableUnitDraft, scalableUnitLayout, tagScalableUnits,
} from '../../packages/core/src/index.ts';

const failures = [];
let checked = 0;

// Probe the installed example before regenerating it. Change one input at a time.
function checkSettings(project, base) {
  const hall = project.halls[0];
  const it = base.power.perHall[0].itKW;
  const budget = analyzeProject({ ...project, halls: [{ ...hall, itPowerBudgetKW: it / 2 }] });
  assert.equal(budget.power.perHall[0].utilization, 2, 'Budget utilization');
  assert.equal(budget.power.perHall[0].itKW, it, 'Budget must not change installed load');

  const job = project.workloads[0];
  const demand = { ...job, inference: { ...job.inference, requestsPerSec: 5 } };
  const loaded = analyzeProject({ ...project, workloads: [demand, ...project.workloads.slice(1)] });
  const w = loaded.workloads[0];
  const target = 5 * job.inference.outputTokens;
  const output = w.outputTokensPerSec;
  assert.ok(output > base.workloads[0].outputTokensPerSec && output <= target, 'Served output');
  if (output < target) {
    assert.ok(Math.abs(output - w.outputCapacityTokensPerSec) < 1e-6, 'Unexplained throughput shortfall');
    assert.ok(loaded.issues.some(i => i.workloadId === job.id && i.severity !== 'info'), 'Missing capacity warning');
  }
  const checks = { target, output, tpotMs: base.workloads[0].tpotMs, loadedTpotMs: w.tpotMs };
  if (base.cooling.liquidHeatKW > 0) {
    const low = analyzeHydraulics(project, hall.id, { pumpSpeedPct: 80 });
    const high = analyzeHydraulics(project, hall.id, { pumpSpeedPct: 90 });
    assert.ok(low.converged && high.converged, 'Hydraulic convergence');
    assert.ok(high.totalFlowLpm > low.totalFlowLpm && high.estimatedPumpKW > low.estimatedPumpKW, 'Pump speed response');
    checks.flowLpm = [low.totalFlowLpm, high.totalFlowLpm];
    checks.pumpKW = [low.estimatedPumpKW, high.estimatedPumpKW];
  }
  return checks;
}

function check(id, gpus) {
  const project = createGpuExampleProject(id, gpus);
  const hall = project.halls[0];
  const initial = analyzeProject(project);
  const initialWarnings = initial.issues.filter(i => i.severity !== 'info').map(i => i.id);
  const settings = gpus <= 1024 ? checkSettings(project, initial) : undefined;
  const plan = scalableUnitDraft(project, hall.id);
  const layout = scalableUnitLayout(project, plan);
  const expected = {
    'gpu-rack': plan.computeRacks * plan.count, 'storage-rack': layout.services.storageRacks,
    'cpu-rack': layout.services.cpuRacks, 'mgmt-rack': layout.services.mgmtRacks, cdu: layout.totalCdus,
  };
  function checkInventory(phase) {
    const counts = {};
    for (const e of project.equipment) {
      if (e.hallId !== hall.id || typeof e.meta?.computeSlot === 'string') continue;
      const category = findCatalogItem(e.catalogId)?.category;
      counts[category] = (counts[category] ?? 0) + 1;
    }
    for (const [key, value] of Object.entries(expected)) assert.equal(counts[key] ?? 0, value, phase + ' ' + key);
  }
  checkInventory('initial');
  const installed = JSON.stringify(project.equipment);
  saveScalableUnit(project, plan);
  assert.equal(JSON.stringify(project.equipment), installed, 'Saving the SU changed installed equipment');
  const restored = scalableUnitDraft(JSON.parse(JSON.stringify(project)), hall.id);
  assert.deepEqual(restored, JSON.parse(JSON.stringify(plan)), 'Definition round trip');
  const result = autoSizeHall(project, hall.id, {
    ...scalableUnitLayout(project, restored), templateId: restored.templateId,
    crahCatalogId: project.cooling.crahCatalogId, marginM: 1, podsPerWave: 2, autoSize: true, rightSize: true,
    crahStrategy: 'perimeter', crahWalls: 'auto', servicesZone: 'row-ends',
    grid: { auto: true, orientation: 'x', columns: 1 },
  });
  assert.ok(result.ok, 'Layout rejected');
  tagScalableUnits(project, hall.id);
  checkInventory('regenerated');
  const racks = project.equipment.filter(e => e.catalogId === plan.platformId);
  const units = new Set(racks.map(e => e.meta?.suInstance));
  assert.ok(!units.has(undefined) && units.size === plan.count, 'SU membership');
  assert.equal(result.analysis.summary.gpus, gpus, 'Analysis GPU count');
  assert.equal(result.analysis.network.unconnectedLinks ?? 0, 0, 'Unconnected links');
  assert.deepEqual(result.analysis.issues.filter(i => i.severity === 'error').map(i => i.id), [], 'Analysis errors');
  const warnings = result.analysis.issues.filter(i => i.severity === 'warning').map(i => i.id);
  const final = project.halls[0];
  return { id, gpus, units: units.size, ...expected, itMW: result.analysis.summary.itMW,
    width: final.width, depth: final.depth, crahWalls: final.layoutPolicy?.crahWalls,
    initialWarnings, warnings, settings };
}

for (const { id, sizes } of GPU_EXAMPLES) {
  for (const n of sizes) {
    try {
      const row = check(id, n);
      console.log(JSON.stringify(row));
      assert.deepEqual(row.initialWarnings, [], 'Initial design');
      assert.deepEqual(row.warnings, [], 'Regenerated design');
      checked++;
    } catch (error) {
      failures.push({ id, gpus: n, error: String(error).slice(0, 500) });
    }
  }
}
console.error({ checked, failures });
if (failures.length) process.exitCode = 1;
