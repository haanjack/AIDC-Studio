import { autoSizeHall, createEmptyProject, createGpuExampleProject, findLayoutTemplate, saveScalableUnit, scalableUnitDraft, tagScalableUnits } from '../../src/index.ts';

/** A custom facility design, used to check the capacity and SU features independently of the example picker. */
export function heliosCapacityFixture(gpus: 864 | 3456 = 864) {
  const reference = createGpuExampleProject('helios-mi455x', 216);
  const project = createEmptyProject({ preset: 'orw-liquid-sidecar' });
  project.name = `Helios facility · ${gpus} GPU`;
  project.network = reference.network;
  project.workloads = reference.workloads;
  project.planning = reference.planning;
  project.growth = 'single-build';
  const hall = project.halls[0];
  hall.itPowerBudgetKW = 0;
  hall.liquidCoolingBudgetKW = 0;
  hall.airCoolingBudgetKW = 0;
  const template = findLayoutTemplate('wide-rackscale-liquid-du')!;
  const result = autoSizeHall(project, hall.id, {
    templateId: template.id,
    template: { ...template.pod, gpuRackCatalogId: 'amd-helios-mi455x-2nic', scaleOutSwitchCatalogId: project.network.scaleOut.switchCatalogId, racksPerRow: 3, rowsPerPod: 1 },
    pods: gpus / 216,
    services: { spineRacks: 'auto', storageRacks: 1, cpuRacks: 1, mgmtRacks: 1 },
    crahCatalogId: 'crah-generic-400',
    autoSize: true, rightSize: true, budgets: 'fit',
    marginM: 1, podsPerWave: 2, crahStrategy: 'perimeter', crahWalls: 'auto',
    servicesZone: 'row-ends', reserveServicePositions: false,
    grid: { auto: true, orientation: 'x', columns: 1 },
  });
  if (!result.ok || result.analysis.summary.gpus !== gpus) throw new Error('Helios facility fixture did not fit');
  project.cooling.hydraulics = { pumpSpeedPct: 34 };
  project.halls[0].facilityPowerBudgetKW = gpus === 864 ? 5000 : 20000;
  saveScalableUnit(project, { ...scalableUnitDraft(project, hall.id), name: 'Helios facility unit', computeRacks: 12, count: gpus / 864 });
  tagScalableUnits(project, hall.id);
  return project;
}
