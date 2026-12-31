import { describe, expect, it } from 'vitest';
import { analyzeNetwork, buildComputeInventory, cableTypes, createGpuExampleProject, defaultStorageScenario, evaluateStorageScenario,
  findCatalogItem, inferenceKvPayload, storageScenarioHall, storageServingLimit, validStorageScenario, type StorageScenario, type WorkloadBlueprint } from '../src/index.ts';

import { storagePromptPlan } from '../src/engines/storageScenario.ts';
import { inferencePromptTokens, storagePrompt } from '../src/workload/inference.ts';

function fixture(gpu: 'mi355x' | 'gb300-nvl72' = 'mi355x') {
  const project = createGpuExampleProject(gpu, gpu === 'mi355x' ? 512 : 144);
  const hall = project.halls[0];
  const nodes = buildComputeInventory(project).flatMap(group => group.nodes);
  const network = analyzeNetwork(project);
  const original = project.workloads[0];
  const w: WorkloadBlueprint = { ...original, model: { ...original.model, layers: 32, kvHeads: 8, headDim: 128,
    numHeads: 32, hiddenSize: 4096, mla: undefined, attentionWindow: undefined, kvCacheLayerFraction: 1 },
    inference: { ...original.inference!, disaggregated: false, kvPrecision: 'bf16', inputTokens: 1024,
      cachedPrefixTokens: 0, requestsPerSec: 10 } };
  const input: StorageScenario = { ...defaultStorageScenario(hall, w), backend: 'rdmaFs', rdmaConfirmed: true,
    cacheTier: 'off', datasetTB: 0, datasetGBps: 0, copies: 1, retained: 1, writers: 1 };
  const run = (patch: Partial<StorageScenario> = {}, wl = w) => {
    const s = { ...input, ...patch };
    return evaluateStorageScenario(storageScenarioHall(project, hall, nodes, network, s), wl, s);
  };
  return { project, hall, nodes, network, w, input, run };
}

describe('storage network and GPU traffic', () => {
  it('reserves background bandwidth before queueing and charges idle power once', () => {
    const { run, w } = fixture();
    const s = { cacheTier: 'storage' as const, restorePct: 100, spillPct: 0, datasetGBps: 1 };
    const gb = inferenceKvPayload(w, 1024).gb;
    const idle = run({ datasetGBps: 0 });
    expect(idle.storageKW).toBe(7);
    const busy = run({ ...s, fabricCapGBps: 1 + 20 * gb });
    expect(busy.storageKW).toBeCloseTo(7 + 8 * (1 + 10 * gb) / 64);
    expect(busy.queue?.readMs).toBeCloseTo(25);
    expect(busy.queue?.writeMs).toBe(0);
    // At exactly 100% utilization the steady-state queue has no finite mean.
    for (const datasetGBps of [0, 1, 10, 16]) {
      expect(run({ ...s, datasetGBps, fabricCapGBps: datasetGBps + 10 * gb }).queue).toBeUndefined();
    }
    expect(run({ ...s, fabricCapGBps: 1 + 10.01 * gb }).queue!.readMs).toBeGreaterThan(1000);
    expect(run({ ...s, fabricCapGBps: 1 + 9 * gb }).queue).toBeUndefined();
    expect(run({ ...s, fabricCapGBps: 1 + 40 * gb }).queue!.readMs).toBeLessThan(25);
  });

  it('models read and shared service before decoding and amortizes only blocking writes', () => {
    const { w, run, input } = fixture();
    const s = { cacheTier: 'storage' as const, restorePct: 50, spillPct: 100, readLatencyMs: 4, writeLatencyMs: 8,
      fabricCapGBps: 3, datasetGBps: 2 };
    const payload = inferenceKvPayload(w, 1024).gb;
    const timing = run(s).timing!;
    expect(timing.ttftMs).toBeCloseTo(4 + payload * 500);
    expect(timing.tpotMs).toBe(0);
    expect(run({ ...s, blockingSpillPct: 50 }).timing!.tpotMs).toBeCloseTo(timing.writeMs * .5 / w.inference!.outputTokens);
    expect(run({ ...s, restorePct: 0 }).timing!.ttftMs).toBe(0);
    expect(run({ ...s, datasetGBps: 3 }).timing).toBeUndefined();
    const shared = run({ ...s, pdRoute: 'shared' }, { ...w, inference: { ...w.inference!, disaggregated: true } });
    expect(shared.timing!.ttftMs).toBeGreaterThan(timing.ttftMs);
    expect(validStorageScenario({ ...input, readLatencyMs: -1 })).toBe(false);
    expect(validStorageScenario({ ...input, blockingSpillPct: 101 })).toBe(false);
  });

  it('charges only the selected handoff to scale-out after restoring KV', () => {
    const { w, input } = fixture();
    const inf = { ...w.inference!, disaggregated: true, cachedPrefixTokens: 256 };
    const prompt = inferencePromptTokens(inf);
    const scenario = { ...input, cacheTier: 'storage' as const, restorePct: 50 };
    for (const [pdPayload, tokens] of [['new', 384], ['prefillRestore', 768], ['full', 1024]] as const) {
      for (const pdRoute of ['shared', 'scaleOut'] as const) {
        const plan = storagePromptPlan(prompt, { ...scenario, pdPayload, pdRoute });
        expect(plan.handoff).toBe(tokens);
        expect(inferencePromptTokens({ ...inf, [storagePrompt]: plan })).toMatchObject({
          gpuCached: 256, remoteCached: 384, uncached: 384, transfer: pdRoute === 'shared' ? 0 : tokens,
        });
      }
    }
  });

  it('reserves background I/O, limits output by restore bytes and blocks unverified direct storage', () => {
    const { project, hall, nodes, network, input, w } = fixture();
    const data = storageScenarioHall(project, hall, nodes, network, input);
    const scenario = { ...input, cacheTier: 'storage' as const, restorePct: 100, datasetGBps: 2, fabricCapGBps: 3 };
    const result = storageServingLimit(data, w, scenario, 10);
    const payload = inferenceKvPayload(w, 1024).gb;
    expect(result.requestsPerSec).toBeCloseTo(1 / payload, 6);
    expect(result.outputTokensPerSec).toBeCloseTo(w.inference!.outputTokens / payload, 4);
    expect(result.limiter).toBe('stage.fabricRx');
    expect(storageServingLimit(data, w, { ...scenario, extraRacks: 2 }, 10)).toEqual(result);
    expect(storageServingLimit(data, w, { ...scenario, backend: 'gds', gdsConfirmed: true }, 10))
      .toMatchObject({ requestsPerSec: 0, limiter: 'issue.gds' });
    expect(storageServingLimit(data, w, { ...scenario, datasetGBps: 0 }, 10).requestsPerSec).toBe(10);
  });

  it('uses host staging only on the staged path and accounts for retained KV capacity', () => {
    const { project, hall, nodes, network, input, w } = fixture('gb300-nvl72');
    const data = storageScenarioHall(project, hall, nodes, network, input);
    const staged = { ...input, cacheTier: 'storage' as const, restorePct: 50, stagingPerHostGBps: 0 };
    expect(storageServingLimit(data, w, staged, 10).requestsPerSec).toBe(0);
    const direct = { ...staged, backend: 'gds' as const, gdsConfirmed: true };
    expect(storageServingLimit(data, w, direct, 10).requestsPerSec).toBe(10);
    expect(storageServingLimit(data, w, { ...direct, warmCacheGB: 1e10 }, 10))
      .toMatchObject({ requestsPerSec: 0, limiter: 'cacheCapacity' });
  });

  it('shares media for reads and writes, uses both NIC directions and preserves a fixed uplink after adding racks', () => {
    const { run } = fixture();
    const burst = { checkpointTB: 1, readers: 1, windowS: 10 };
    const installed = run(burst);
    expect(installed.nodes).toBe(8);
    expect(installed.flows.map(f => [f.delivered, f.seconds, f.limits])).toEqual([[32, 31.25, ['media']], [32, 31.25, ['media']]]);
    const expanded = run({ ...burst, extraRacks: 1 });
    expect(expanded.nodes).toBe(16);
    expect(expanded.flows.map(f => f.seconds)).toEqual([15.625, 15.625]);
    for (const extraRacks of [0, 1]) {
      const limited = run({ ...burst, fabricCapGBps: 10, extraRacks });
      expect(limited.flows.map(f => [f.delivered, f.seconds])).toEqual([[10, 100], [10, 100]]);
      expect(limited.flows.map(f => f.limits)).toEqual([['fabricTx'], ['fabricRx']]);
    }
  });

  it('models client-issued copies on write only and releases bandwidth after a shorter checkpoint finishes', () => {
    const { run } = fixture();
    const r = run({ checkpointTB: 1, readers: 1, copies: 2, retained: 3, windowS: 1000, readPerServerGBps: 1 });
    const [write, read] = r.flows;
    expect(r.requiredTB).toBe(6);
    expect(r.fits).toBe(true);
    expect(write.demand).toBe(2);
    expect(read.demand).toBe(1);
    expect(write.seconds).toBeCloseTo(2000 / 56);
    expect(read.seconds).toBeCloseTo(125);
  });

  it('counts GPU-to-GPU handoff and KV spill and restore on their own paths', () => {
    const { w, run } = fixture();
    w.inference!.disaggregated = true;
    const split = { cacheTier: 'storage' as const, restorePct: 25, spillPct: 50 };
    const r = run(split);
    const full = 2 * 32 * 8 * 128 * 2 * 1024 * 10 / 1e9;
    const [pd, spill, restore] = r.flows;
    expect(pd.demand).toBeCloseTo(full * .75, 9);
    expect(spill.demand).toBeCloseTo(full * .75 * .5, 9);
    expect(restore.demand).toBeCloseTo(full * .25, 9);
    expect(pd.path).toEqual(['gpuDma', 'peer', 'gpuDma']);
    expect(r.stages.find(s => s.id === 'media')?.offered).toBeCloseTo(spill.demand + restore.demand, 9);
    expect(r.stages.find(s => s.id === 'gpuDma')?.offered).toBeCloseTo(2 * pd.demand + spill.demand + restore.demand, 9);
    const converged = run({ ...split, pdRoute: 'shared', fabricCapGBps: .5 });
    expect(converged.flows.every(f => f.delivered < f.demand)).toBe(true);
    expect(converged.flows[0].path).not.toContain('media');
    expect(converged.stages.find(s => s.id === 'fabricTx')!.delivered).toBeCloseTo(.5);
    expect(run({ ...split, activeHosts: 1 }).flows[0]).toMatchObject({ issue: 'peerHosts', delivered: 0 });
  });

  it('accounts for object requests using the KV and bulk chunk sizes on one gateway', () => {
    const { run } = fixture();
    const params = { backend: 'object' as const, datasetGBps: 8, objectMB: 8, kvObjectMB: .125, objectOps: 1000,
      cacheTier: 'storage' as const, restorePct: 50, spillPct: 100 };
    const a = run(params);
    const b = run({ ...params, extraRacks: 2 });
    const kv = a.spillGBps + a.restoreGBps;
    const gate = a.stages.find(s => s.id === 'gateway')!;
    expect(gate.offered).toBeCloseTo(1000 + kv * 1000 / .125);
    expect(gate.delivered).toBeCloseTo(1000);
    expect(b.flows.map(f => f.delivered)).toEqual(a.flows.map(f => f.delivered));
    expect(a.flows.every(f => f.limits.includes('gateway') && f.path.includes('hostStage'))).toBe(true);
  });

  it('requires a compatible client, RDMA path and cuFile mount for remote GDS and bypasses host staging', () => {
    const amd = fixture(), nv = fixture('gb300-nvl72');
    const gds = { backend: 'gds' as const, datasetGBps: 10, stagingPerHostGBps: 0 };
    expect(amd.run({ ...gds, gdsConfirmed: true }).flows[0].issue).toBe('gds');
    expect(nv.run(gds).flows[0].issue).toBe('gds');
    expect(nv.run({ ...gds, gdsConfirmed: true, rdmaConfirmed: false }).flows[0].issue).toBe('rdma');
    const direct = nv.run({ ...gds, gdsConfirmed: true }).flows[0];
    expect(direct.delivered).toBe(10);
    expect(nv.run({ ...gds, gdsConfirmed: true, accessFabric: 'storage' }).flows[0].delivered).toBe(0);
    expect(direct.path).not.toContain('hostStage');
    const staged = nv.run({ ...gds, backend: 'rdmaFs' }).flows[0];
    expect(staged).toMatchObject({ delivered: 0, limits: ['hostStage'] });
    expect(nv.run({ ...gds, gdsConfirmed: true, storageGpuGBps: .25 }).flows[0])
      .toMatchObject({ delivered: 2, limits: ['storageGpu'] });
  });

  it('uses local or remote RAM without charging disk and limits retention by the reserved memory', () => {
    const { run, project, w } = fixture();
    project.equipment = project.equipment.filter(e => e.catalogId !== 'storage-rack-afa');
    w.inference!.disaggregated = true;
    const params = { restorePct: 40, spillPct: 70, retentionS: 100, cacheRamGB: 1, warmCacheGB: 3 };
    const local = run({ ...params, cacheTier: 'host' });
    expect(local.ramShortGB).toBeCloseTo(3 + local.spillGBps * 100 - 1);
    expect(local.flows.find(f => f.id === 'restore')?.path).toEqual(['gpuDma', 'hostStage']);
    expect(local.stages.some(s => s.id === 'media' || s.id === 'clientRx')).toBe(false);
    const remote = run({ ...params, cacheTier: 'remoteRam', remoteRamGBps: 0 });
    expect(remote.flows.find(f => f.id === 'restore')).toMatchObject({ delivered: 0, limits: ['remoteRam'] });
    expect(remote.flows[0].delivered).toBeCloseTo(remote.flows[0].demand);
    expect(remote.stages.some(s => s.id === 'media' || s.id === 'serverRx')).toBe(false);
    expect(remote.inferenceIO?.requestPathRps).toBe(0);
    const asyncSpill = run({ ...params, restorePct: 0, cacheTier: 'remoteRam', remoteRamGBps: 0 });
    expect(asyncSpill.inferenceIO).toMatchObject({ requestPathRps: 10, sustainableRps: 0, spillBacklogGBps: asyncSpill.spillGBps });
    const emptyCache = run({ cacheTier: 'host', spillPct: 0, restorePct: 100, cacheRamGB: 0 });
    expect(emptyCache.ramShortGB).toBeGreaterThan(0);
    expect(emptyCache.flows.find(f => f.id === 'restore')).toMatchObject({ issue: 'cacheRam', delivered: 0 });
  });

  it('restores traced non-GPU hits once and handles KV precision, sliding windows and MLA', () => {
    const { run, w } = fixture();
    w.inference!.disaggregated = true;
    w.inference!.prefixCacheTrace = { benchmarkId: 'trace', source: 'fixture', accelerator: 'gpu',
      gpuHitRate: .2, cpuHitRate: .3, externalHitRate: .4 };
    const r = run({ cacheTier: 'host', restorePct: null, spillPct: 0 });
    expect(r.restoreGBps).toBeCloseTo(r.kvGB * 10 * .4, 10);
    expect(r.flows.find(f => f.id === 'pd')!.demand).toBeCloseTo(r.kvGB * 10 * .4, 10);
    const forwarded = run({ cacheTier: 'host', pdPayload: 'prefillRestore', restorePct: null });
    const coldDecode = run({ cacheTier: 'host', pdPayload: 'full', restorePct: null });
    expect(forwarded.flows.find(f => f.id === 'pd')!.demand).toBeCloseTo(r.kvGB * 10 * .8);
    expect(coldDecode.flows.find(f => f.id === 'pd')!.demand).toBeCloseTo(r.kvGB * 10);
    expect(coldDecode.restoreGBps).toBe(r.restoreGBps);
    w.model.attentionWindow = 128;
    expect(inferenceKvPayload(w, 1024).tokenResidency).toBe(128);
    w.model.mla = { dLatent: 512, dRope: 64 };
    w.inference!.kvPrecision = 'fp8';
    expect(inferenceKvPayload(w, 1024).gb).toBeCloseTo(32 * 576 * 1024 / 1e9, 10);
  });

  it('keeps missing endpoints, zero throughput, missing rack models and empty traffic explicit', () => {
    const { run, project, input, hall, nodes, network } = fixture();
    expect(validStorageScenario(input)).toBe(true);
    expect(validStorageScenario({ ...input, extraRacks: -1 })).toBe(false);
    expect(validStorageScenario({ ...input, restorePct: Infinity })).toBe(false);
    expect(run({ activeHosts: 0, checkpointTB: 1 }).flows[0]).toMatchObject({ issue: 'clients', seconds: null });
    expect(run({ extraRacks: 1, extraRackId: 'missing' }).fits).toBe(false);
    project.network.frontend.enabled = false;
    project.network.storage.enabled = false;
    expect(run({ checkpointTB: 1 }).flows[0]).toMatchObject({ delivered: 0, seconds: null });
    expect(run({ checkpointTB: 0 }).flows).toHaveLength(0);
    expect(storageScenarioHall(project, { ...hall, id: 'other-hall' }, nodes, network).clientHosts).toBe(0);
  });

  it('uses negotiated endpoint cabling in the selected hall and never pools disks behind an unreachable run', () => {
    const { run, network, project } = fixture();
    const storageId = project.equipment.find(e => e.catalogId === 'storage-rack-afa')!.id;
    const wires = network.cableRuns.filter(c => c.fabricKey === 'storage' && (c.fromId === storageId || c.toId === storageId));
    expect(wires).toHaveLength(1);
    wires[0].count = 1; wires[0].speedGbps = 40;
    expect(run({ datasetGBps: 10 }).flows[0]).toMatchObject({ delivered: 5, limits: ['serverTx'] });
    // the flag the network engine sets on a run that no cable type reaches under the cabling policy
    wires[0].unreachable = true;
    const flagged = run({ datasetGBps: 10 });
    expect(flagged.usableTB).toBe(0);
    expect(flagged.flows[0].delivered).toBe(0);
    // …and a run without the flag that is longer than the reach of its own cable type
    delete wires[0].unreachable;
    wires[0].lengthM = cableTypes().find(c => c.id === wires[0].cableTypeId)!.maxReachM + 1;
    const tooLong = run({ datasetGBps: 10 });
    expect(tooLong.usableTB).toBe(0);
    expect(tooLong.flows[0].delivered).toBe(0);
  });

  it('flags an unreachable run on the run itself: the display list holds labels, never run ids', () => {
    const { project } = fixture();
    const networkRacks = project.equipment.filter(e => findCatalogItem(e.catalogId)?.category === 'network-rack');
    expect(networkRacks.length).toBeGreaterThan(0);
    const reachable = analyzeNetwork(project);
    expect(reachable.unreachableRuns ?? []).toEqual([]);
    expect(reachable.cableRuns.some(r => r.unreachable)).toBe(false);
    // the network engine decides reachability: 3 km away, no cable type reaches any bundle of this rack
    const rack = networkRacks[0];
    rack.position = { x: rack.position.x + 3000, y: rack.position.y };
    const network = analyzeNetwork(project);
    const flagged = network.cableRuns.filter(r => r.unreachable === true);
    const labels = network.unreachableRuns ?? [];
    expect(flagged.length).toBeGreaterThan(0);
    expect(flagged).toHaveLength(labels.length);
    const tag = (id: string) => project.equipment.find(e => e.id === id)?.tag ?? id;
    for (const r of flagged) {
      // one display label per flagged run, in the layout/remedies.ts + layout/autosize.ts format
      expect(labels).toContain(`${tag(r.fromId)}→${tag(r.toId)} ${r.lengthM} m @${r.speedGbps}G`);
      expect(r.lengthM).toBeGreaterThan(cableTypes().find(c => c.id === r.cableTypeId)!.maxReachM);
      // consumers match identity on the run flag: a run id never appears in the label list
      expect(labels).not.toContain(r.id);
    }
    // every bundle of the moved rack is flagged, and nothing else is
    expect(network.cableRuns.filter(r => !r.unreachable && (r.fromId === rack.id || r.toId === rack.id))).toHaveLength(0);
    expect(network.cableRuns.filter(r => r.unreachable).every(r => r.fromId === rack.id || r.toId === rack.id)).toBe(true);
  });
});
