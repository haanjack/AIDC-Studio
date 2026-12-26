import { describe, expect, it } from 'vitest';
import {
  analyzeProject, createGpuExampleProject, findCatalogItem, GPU_EXAMPLES, gpuExampleSizing, layoutOptionsFromProject, NODE_SPECS,
  podSizing, buildCableSchedule, buildExperimentGraph, buildSwitchUnits, testExperimentPath, analyzeEnergy,
  rackSlotMap, scalableUnitLayout,
} from '../src/index.ts';

describe('GPU reference examples', () => {
  it.each(GPU_EXAMPLES.flatMap((example) => example.sizes.map((count) => ({ id: example.id, count }))))(
    '$id places exactly $count GPUs and survives a save/load round trip',
    ({ id, count }) => {
      const project = createGpuExampleProject(id, count);
      const loaded = JSON.parse(JSON.stringify(project));
      const analysis = analyzeProject(loaded);
      expect(analysis.summary.gpus).toBe(count);
      expect(analysis.issues.filter((issue) => issue.severity === 'error' || issue.severity === 'warning')).toEqual([]);
      expect(analysis.network.unconnectedLinks).toBe(0);
      expect(analysis.network.fabrics.every(fabric=>fabric.feasible!==false)).toBe(true);
      expect(project.notes[0].body).toContain('https://');
      expect(project.workloads).toHaveLength(1);
      const workload = project.workloads[0];
      expect(workload).toMatchObject({ presetId: 'deepseek-r1', kind: 'llm-inference' });
      expect(workload.model!.seqLen).toBeGreaterThanOrEqual(workload.inference!.inputTokens + workload.inference!.outputTokens);
      expect(analysis.workloads[0].servedRequestsPerSec).toBe(workload.inference!.requestsPerSec);
      if (id === 'hgx-h100-air-4x' || id === 'dgx-h100-superpod') {
        expect(workload.inference!.parallelism).toMatchObject({ tp: 8, pp: 2, ep: 8 });
      }
      const options = layoutOptionsFromProject(loaded, loaded.halls[0], { templateId: loaded.halls[0].layoutPolicy.templateId });
      const rackGpus = findCatalogItem(options.template.gpuRackCatalogId)!.compute!.gpus;
      expect(options.pods * podSizing(options.template).racks * rackGpus).toBe(count);
    },
  );

  it('models the DGX B300 server and AC SuperPOD rack with eight-GPU NVLink domains', () => {
    const server = NODE_SPECS.find((node) => node.id === 'nvidia-dgx-b300-node')!;
    expect(server).toMatchObject({
      vendor: 'NVIDIA', rackUnits: 10, memoryGB: 2048, weightKg: 168,
      gpu: { count: 8, scaleUp: { domainSize: 8 } },
      power: { nameplateKW: 15 }, cooling: { liquidFraction: 0 },
    });
    expect(gpuExampleSizing('dgx-b300', 576)).toEqual({
      catalogId: 'nvidia-dgx-b300-4x', nodes: 72, racks: 18, scalableUnits: 1,
    });
    expect(findCatalogItem('nvidia-dgx-b300-4x')).toMatchObject({
      compute: { gpus: 32, nodesPerRack: 4, scaleUp: { domainSize: 8 } },
      power: { nameplateKW: 60 },
    });
  });

  it('keeps NVL72 rack quantities and AMD node quantities tied to their respective references', () => {
    expect(gpuExampleSizing('gb300-nvl72', 576)).toMatchObject({ nodes: 144, racks: 8 });
    expect(gpuExampleSizing('mi355x', 128)).toMatchObject({ nodes: 16, racks: 2 });
    expect(gpuExampleSizing('mi355x', 8)).toMatchObject({ catalogId: 'amd-mi355x-dlc-1x', nodes: 1, racks: 1 });
    expect(gpuExampleSizing('mi355x', 4096)).toMatchObject({ catalogId: 'amd-mi355x-dlc-8x', nodes: 512, racks: 64 });
    expect(gpuExampleSizing('mi355x', 8192)).toMatchObject({ catalogId: 'amd-mi355x-dlc-8x', nodes: 1024, racks: 128 });
    expect(() => createGpuExampleProject('dgx-b300', 72)).toThrow(RangeError);
    expect(() => createGpuExampleProject('gb300-nvl72', 8)).toThrow(RangeError);
    expect(() => createGpuExampleProject('mi355x', 9)).toThrow(RangeError);
  });

  it('sizes a feasible 8K AMD fabric with one 400G scale-out link per GPU', () => {
    const project = createGpuExampleProject('mi355x', 8192);
    const analysis = analyzeProject(project);
    const fabric = analysis.network.fabrics.find(item => item.name.startsWith('Scale-out'))!;
    expect(analysis.summary.gpus).toBe(8192);
    expect(analysis.summary.gpuRacks).toBe(128);
    expect(fabric).toMatchObject({feasible: true, links: 8192, linkGbps: 400});
    expect(fabric.tiers.length).toBeGreaterThanOrEqual(2);
    expect(analysis.issues.filter(issue => issue.severity === 'error')).toEqual([]);
  });

  it('wires the public Galaxy Torus with 48 peer cables, no compute switches, and a surviving path',()=>{
    const project=createGpuExampleProject('tenstorrent-galaxy-torus',128);
    const analysis=analyzeProject(project);
    const fabric=analysis.network.fabrics.find(f=>f.direct);
    expect(fabric).toMatchObject({endpoints:4,links:48,linkGbps:800,totalSwitches:0,bisectionGbps:12800});
    const rows=buildCableSchedule(project,analysis).filter(row=>row.tier==='direct');
    expect(rows).toHaveLength(48);
    expect(new Set(rows.flatMap(row=>[row.fromEndpoint,row.toEndpoint].map(port=>JSON.stringify(port)))).size).toBe(96);
    const graph=buildExperimentGraph(rows,buildSwitchUnits(project,analysis),project.equipment);
    const from=graph.nodes[0].id,to=graph.nodes[3].id;
    const baseline=testExperimentPath(graph,from,to).baseline!;
    expect(baseline.nodes).toHaveLength(3);
    const failed=baseline.links[0];
    const rerouted=testExperimentPath(graph,from,to,[failed]).surviving;
    expect(rerouted?.bottleneckGbps).toBe(800);
    expect(rerouted?.links).not.toContain(failed);
    expect(analyzeEnergy(project,{durationHours:1,loadSource:'workloads'}).samples[0].workloadInput?.unservedKW).toBeCloseTo(0,6);
  });

  it.each([['vr-nvl72-spectrum',216,3],['rubin-nvl8-superpod',576,9]] as const)(
    'places both rack rows of the %s odd-sized SU', (id,count,racks)=>{
      const project=createGpuExampleProject(id,count);
      expect(project.scalableUnits?.[0].computeRacks).toBe(racks);
      expect(project.containments).toHaveLength(1);
      expect(analyzeProject(project).issues.some(i=>i.id.startsWith('layout-aisle-unpaired'))).toBe(false);
    },
  );

  it('sets up the Rubin and LPX study with distinct GPU and LPU inventory and connected service racks', () => {
    const project = createGpuExampleProject('vr-nvl72-lpx', 288);
    const lpXs = project.equipment.filter(item => item.meta?.computeSlot === 'lpx');
    const analysis = analyzeProject(project);
    expect(lpXs).toHaveLength(2);
    expect(analysis.summary).toMatchObject({ gpuRacks: 4, gpus: 288, acceleratorChips: 512, errors: 0 });
    expect(scalableUnitLayout(project, project.scalableUnits![0])).toMatchObject({
      template: { accelerators: [{ slotId: 'lpx', catalogId: 'nvidia-groq3-lpx', racksPerDu: 2 }] },
      services: { storageRacks: 1, cpuRacks: 1, mgmtRacks: 1 },
    });
    const map = rackSlotMap(findCatalogItem(lpXs[0].catalogId)!, undefined, findCatalogItem);
    const trays = map.slots.filter(slot => slot.category === 'gpu-node');
    expect(trays).toHaveLength(16);
    expect(trays.every(slot => slot.units === 2)).toBe(true);
    const cables = buildCableSchedule(project, analysis);
    for (const rack of lpXs) expect(cables.some(row => row.fabricKey === 'frontend'
      && (row.fromEndpoint?.equipmentId === rack.id || row.toEndpoint?.equipmentId === rack.id))).toBe(true);
    expect(analysis.network.unconnectedLinks).toBe(0);
  });
});
