import { describe, expect, it } from 'vitest';
import {
  acceptanceDesignFingerprint, acceptanceRunKey, analyzeHydraulics, analyzeProject, buildComputeInventory, buildTestKitModels,
  createGpuExampleProject, generateTestPlan, hallStorageAccess, networkDeliverableData, placeReplicas,
  readAcceptanceResult, rehearseWorkload, simulateStorageIo, storedAcceptanceRuns, type WorkloadBlueprint,
} from '../src/index.ts';

const request = { replicas: 8, gpusPerReplica: 64, reservedGpusPerNode: 0, topology: 'rack' } as const;

describe('deployment rehearsal', () => {
  it('uses the same node identities in separate AMD and NVIDIA commissioning scopes', () => {
    const project = createGpuExampleProject('mi355x', 512);
    const other = createGpuExampleProject('gb300-nvl72', 72);
    const hallId = 'nvidia-hall', fabricId = 'nvidia-fabric';
    project.halls.push({ ...other.halls[0], id: hallId,
      installedSuFabrics: [{ id: fabricId, name: 'GB300 scale-out', scaleOut: other.network.scaleOut }] });
    project.equipment.push(...other.equipment.map(e => ({ ...e, id: 'nvidia-' + e.id, hallId,
      podId: e.podId && 'nvidia-' + e.podId, meta: { ...e.meta, suFabricId: fabricId } })));
    const analysis = analyzeProject(project);
    const { ipPlan, cableSchedule } = networkDeliverableData(project, analysis);
    const scopes = buildComputeInventory(project);
    const kits = buildTestKitModels(project, analysis, ipPlan, cableSchedule);
    const amd = kits.find(kit => kit.vendor === 'amd')!;
    const nvidia = kits.find(kit => kit.vendor === 'nvidia')!;
    expect(kits).toHaveLength(2);
    expect(amd).toMatchObject({ tool: 'rccl-tests', gpusPerNode: 8 });
    expect(nvidia).toMatchObject({ tool: 'nccl-tests', gpusPerNode: 4, fabric: other.network.scaleOut.fabric });
    expect(amd.nodes).toHaveLength(64);
    expect(nvidia.nodes).toHaveLength(18);
    for (const kit of kits) {
      const scope = scopes.find(scope => scope.id === kit.scopeId)!;
      expect(new Set(kit.nodes.map(node => node.nodeKey))).toEqual(new Set(scope.nodes.map(node => node.id)));
      expect(new Set(kit.nodes.map(node => node.gpus))).toEqual(new Set([kit.gpusPerNode]));
      expect(kit.nodes.some(node => Object.keys(node.leafByNic).length > 0)).toBe(true);
      const otherHosts = new Set(kits.filter(otherKit => otherKit !== kit).flatMap(otherKit => otherKit.nodes.map(node => node.hostname)));
      expect(kit.expectedLinks.some(link => otherHosts.has(link.aDevice) || otherHosts.has(link.bDevice))).toBe(false);
    }
    const files = generateTestPlan(project, analysis, { cableSchedule, ipPlan });
    const manifest = JSON.parse(files.find(file => file.path === 'scopes.json')!.content);
    expect(manifest.scopes.map((scope: { scopeId: string }) => scope.scopeId)).toEqual(kits.map(kit => kit.scopeId));
    for (const kit of kits) {
      const expected = JSON.parse(files.find(file => file.path === `scope-${kit.scopeId}/inventory/expected.json`)!.content);
      expect(expected).toMatchObject({ projectId: project.id, designFingerprint: acceptanceDesignFingerprint(project), scopeId: kit.scopeId });
    }
  });

  it('compares normal placement with a rack outage and identifies stranded GPUs', () => {
    const project = createGpuExampleProject('mi355x', 512);
    const workload: WorkloadBlueprint = {
      id: 'rehearsal', name: 'Inference', kind: 'llm-inference', gpuShare: 1, durationDays: 1,
      model: { name: '70B', paramsB: 70, activeParamsB: 70, layers: 80, hiddenSize: 8192, seqLen: 8192 },
      inference: { requestsPerSec: 20, inputTokens: 2000, outputTokens: 200, ttftSloMs: 1000, tpotSloMs: 50, disaggregated: false },
    };
    project.workloads = [workload];
    const analysis = analyzeProject(project);
    const nodes = buildComputeInventory(project).flatMap(scope => scope.nodes);
    const rackId = nodes[0].rackId;
    const result = rehearseWorkload(project, analysis, workload, { ...request, offlineRackId: rackId });
    expect(result.normal).toMatchObject({ placedReplicas: 8, eligibleGpus: 512, assignedHosts: 64 });
    expect(result.maintenance).toMatchObject({ placedReplicas: 7, waitingReplicas: 1, eligibleGpus: 448, assignedHosts: 56 });
    expect(result.maintenance?.byRack.some(row => row.id === rackId)).toBe(false);
    expect(placeReplicas(nodes, { ...request, reservedGpusPerNode: 1 })).toMatchObject({
      eligibleGpus: 448, placedReplicas: 0, waitingReplicas: 8, reason: 'topology',
    });
    const { pumps } = analyzeHydraulics(project, project.halls[0].id, project.cooling.hydraulics ?? {});
    const cduOutage = rehearseWorkload(project, analysis, workload, { ...request, offlineCduId: pumps[0].equipmentId });
    expect(cduOutage).toMatchObject({ hydraulics: 'checked', normal: { placedReplicas: 8 }, maintenance: { placedReplicas: 0 } });
    expect(rehearseWorkload(project, analysis, workload, { ...request, offlineCduId: 'missing' }))
      .toMatchObject({ hydraulics: 'unverified', maintenance: undefined });
  });

  it('keeps hall-local compute fabrics separate within a declared multi-hall cluster', () => {
    const project = createGpuExampleProject('mi355x', 128);
    const [first] = project.halls;
    const second = { ...structuredClone(first), id: 'hall-second', name: 'Second hall', origin: { x: first.width + 5, y: 0 } };
    project.halls.push(second);
    project.equipment.push(...project.equipment.map(e => ({ ...e, id: 'second-' + e.id, hallId: second.id,
      podId: e.podId && 'second-' + e.podId })));
    project.clusters = [{ id: 'joined', name: 'One cluster', hallIds: [first.id, second.id] }];
    project.network.scaleOut.planes = 2;
    const analysis = analyzeProject(project);
    const { ipPlan, cableSchedule } = networkDeliverableData(project, analysis);
    const kits = buildTestKitModels(project, analysis, ipPlan, cableSchedule);
    expect(kits).toHaveLength(2);
    expect(kits.every(kit => new Set(kit.nodes.map(node => node.hostname.split('-')[0])).size === 1)).toBe(true);
    expect(kits.every(kit => kit.nodes.length === 16 && kit.gpusPerNode === 8)).toBe(true);
    const nodes = buildComputeInventory(project, { clusterAnalysis: analysis.network.clusters }).flatMap(scope => scope.nodes);
    expect(placeReplicas(nodes, { ...request, replicas: 1, gpusPerReplica: 256, topology: 'cluster' }))
      .toMatchObject({ eligibleGpus: 256, waitingReplicas: 1, reason: 'topology' });
  });

  it('shares the physical GPU capacity between prefill and decode', () => {
    const scope = buildComputeInventory(createGpuExampleProject('mi355x', 128))[0];
    const hosts = scope.nodes.slice(0, 2);
    const result = placeReplicas(hosts, {
      ...request, replicas: 2, gpusPerReplica: 6, prefill: { replicas: 2, gpusPerReplica: 4 },
    });
    expect(result).toMatchObject({
      eligibleGpus: 16, assignedGpus: 16, assignedHosts: 2, primary: { placed: 2, waiting: 0 }, prefill: { placed: 1, waiting: 1 },
    });
    expect(result.hosts.every(host => host.gpus === 8)).toBe(true);
  });

  it('bounds checkpoint and model transfer times by the selected clients, usable throughput and copies', () => {
    const project = createGpuExampleProject('mi355x', 512);
    const hall = project.halls[0];
    const access = hallStorageAccess(project, hall.id);
    const input = { startupGB: 140, checkpointTB: 4, simultaneousJobs: 4, checkpointCopies: 2, backgroundGBps: 16, measuredGBps: 48 };
    expect(access.ratedGBps).toBe(64);
    expect(simulateStorageIo(access, input)).toMatchObject({
      usableGBps: 32, coldStartS: 17.5, checkpointWriteS: 1000, checkpointRestoreS: 500,
    });
    expect(simulateStorageIo(hallStorageAccess(project, hall.id, new Set()), input))
      .toMatchObject({ usableGBps: 0, coldStartS: null, checkpointWriteS: null, checkpointRestoreS: null });
  });
});

describe('acceptance evidence', () => {
  it('checks the project ID, ignores record edits in the design hash and keeps lab evidence away from physical links', () => {
    const project = createGpuExampleProject('mi355x', 128);
    const designFingerprint = acceptanceDesignFingerprint(project);
    const report = { schema: 'aidc-testkit/2', runId: 'demo', projectId: project.id, scopeId: 'scope', scopeName: 'Cluster',
      designFingerprint, checks: [{ id: 'links.lldp-match', measured: '', pass: null }],
      stages: { '00-inventory': { gpuMismatch: { 'host-01': 1 } }, '10-links': { missingCableIds: ['BE-101'] } },
    };
    const hardware = readAcceptanceResult(report, project.id);
    expect(hardware).toMatchObject({ failedHosts: ['host-01'], failedCables: ['BE-101'], checks: [{ measured: null }] });
    const software = readAcceptanceResult({ ...report, evidenceKind: 'software-rdma' }, project.id);
    expect(software).toMatchObject({ failedHosts: [], failedCables: [], evidenceKind: 'software-rdma' });
    expect(acceptanceRunKey(software)).not.toBe(acceptanceRunKey(hardware));
    expect(() => readAcceptanceResult(report, 'other')).toThrow('acceptance-project');
    project.acceptanceRuns = [hardware, software];
    expect(storedAcceptanceRuns(project.acceptanceRuns)).toEqual([hardware, software]);
    expect(acceptanceDesignFingerprint(project)).toBe(designFingerprint);
    project.equipment[0].position.x += 0.5;
    expect(acceptanceDesignFingerprint(project)).not.toBe(designFingerprint);
  });
});
