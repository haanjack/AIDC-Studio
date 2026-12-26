import {describe, expect, it} from 'vitest';
import {analyzeHydraulics, analyzeProject, buildCableSchedule, buildSwitchUnits, createGpuExampleProject,
  gpuExampleSizing, summarizeCableSchedule, type Project} from '../src/index.ts';
import {sizeFabricFromPodPorts} from '../src/engines/radix.ts';

function expectComputeRacksPerSu(project: Project, count: number) {
  const plan = project.scalableUnits?.[0];
  expect(plan).toMatchObject({ count, computeRacks: 4 });
  const racks = project.equipment.filter(rack => rack.catalogId === plan!.platformId);
  expect(racks).toHaveLength(count * 4);
  for (let instance = 1; instance <= count; instance++) {
    const members = racks.filter(rack => rack.meta?.suDefinitionId === plan!.id && rack.meta.suInstance === instance);
    expect(members).toHaveLength(4);
  }
}

function expectCooling(project: Project) {
  const result = analyzeHydraulics(project, project.halls[0].id);
  expect(result.converged).toBe(true);
  expect(result.warnings).toEqual([]);
  expect(result.racks.length).toBeGreaterThan(0);
  expect(result.racks.every(r => r.flowLpm >= r.requiredFlowLpm)).toBe(true);
}

describe('MI3XX network design examples', () => {
  it.each([[8,128],[64,128],[128,128],[256,288],[512,576],[1024,1152]])(
    'uses one chassis with enough host ports at %i GPUs', (gpus, ports) => {
      const p = createGpuExampleProject('mi355x-amd', gpus);
      expectCooling(p);
      const a = analyzeProject(p);
      const fabric = a.network.fabrics[0];
      expect(fabric.tiers).toMatchObject([{switches:1, portsPerSwitch:ports, uplinks:0}]);
      expect(fabric.links).toBe(gpus);
      expect(p.scalableUnits?.[0]?.count).toBe(gpus < 256 ? undefined : gpus / 256);
      if (gpus >= 256) expectComputeRacksPerSu(p, gpus / 256);
      expect(summarizeCableSchedule(buildCableSchedule(p,a), buildSwitchUnits(p,a)))
        .toMatchObject({unresolvedEnds:0, overflowPorts:0});
    });
  it.each([[2048,64,10],[4096,128,20],[6144,192,40],[8192,256,40]])(
    'assigns eight rail leaves per 32 hosts at %i GPUs', (gpus, leaves, spines) => {
      const p = createGpuExampleProject('mi355x-amd', gpus);
      expectComputeRacksPerSu(p, gpus / 256);
      expect(gpuExampleSizing('mi355x-amd',gpus).amd?.scalableUnits).toBe(gpus/256);
      expectCooling(p);
      const a = analyzeProject(p);
      expect(a.network.fabrics[0].tiers.map(t=>t.switches)).toEqual([leaves,spines]);
      expect(a.network.unconnectedLinks).toBe(0);
      expect(summarizeCableSchedule(buildCableSchedule(p,a), buildSwitchUnits(p,a)))
        .toMatchObject({unresolvedEnds:0, overflowPorts:0});
    });
  it('reverts to hierarchical sizing beyond the chassis budget',()=>{
    const input={wiring:{singleChassis:true},switchPortsByPod:[129],k:128,rails:1,oversubscription:1};
    expect(sizeFabricFromPodPorts(input).spines).toBeGreaterThan(0);
    expect(sizeFabricFromPodPorts({...input, switchPortsByPod:[64,64]}).spines).toBeGreaterThan(0);
    expect(sizeFabricFromPodPorts({...input, switchPortsByPod:[128],rails:8}).leaves).toBe(8);
  });
});
