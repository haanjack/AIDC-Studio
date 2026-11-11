import { describe, expect, it } from 'vitest';
import {
  analyzeProject, createGpuExampleProject, findCatalogItem, GPU_EXAMPLES, gpuExampleSizing, layoutOptionsFromProject, NODE_SPECS,
} from '../src/index.ts';

describe('GPU reference examples', () => {
  it.each(GPU_EXAMPLES.flatMap((example) => example.sizes.map((count) => ({ id: example.id, count }))))(
    '$id places exactly $count GPUs and survives a save/load round trip',
    ({ id, count }) => {
      const project = createGpuExampleProject(id, count);
      const loaded = JSON.parse(JSON.stringify(project));
      const analysis = analyzeProject(loaded);
      expect(analysis.summary.gpus).toBe(count);
      expect(analysis.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
      expect(project.notes[0].body).toContain('https://');
      expect(project.workloads).toHaveLength(1);
      const options = layoutOptionsFromProject(loaded, loaded.halls[0], { templateId: loaded.halls[0].layoutPolicy.templateId });
      const rackGpus = findCatalogItem(options.template.gpuRackCatalogId)!.compute!.gpus;
      expect(options.pods * options.template.racksPerRow * (options.template.rowsPerPod ?? 2) * rackGpus).toBe(count);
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
    expect(gpuExampleSizing('mi355x', 128)).toMatchObject({ nodes: 16, racks: 4 });
    expect(gpuExampleSizing('mi355x', 8)).toMatchObject({ catalogId: 'amd-mi355x-dlc-1x', nodes: 1, racks: 1 });
    expect(() => createGpuExampleProject('dgx-b300', 72)).toThrow(RangeError);
    expect(() => createGpuExampleProject('gb300-nvl72', 8)).toThrow(RangeError);
    expect(() => createGpuExampleProject('mi355x', 9)).toThrow(RangeError);
  });
});
