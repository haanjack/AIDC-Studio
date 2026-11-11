import { findCatalogItem } from '../../catalog/catalog.ts';
import { createEmptyProject } from '../../collab/projects.ts';
import type { Project } from '../../model/types.ts';
import { inferProfile } from '../../model/upgrade.ts';
import type { StandardsPresetId } from '../../standards/types.ts';
import { findModelPreset, presetModelFields } from '../../workload/presets.ts';
import { autoSizeHall } from '../autosize.ts';
import { findLayoutTemplate } from '../templates/index.ts';

export type GpuExampleId = 'gb300-nvl72' | 'dgx-b300' | 'mi355x';

interface GpuExample {
  id: GpuExampleId;
  name: string;
  nodeKind: 'tray' | 'server';
  gpusPerNode: number;
  rackCatalogId: string;
  singleNodeRackCatalogId?: string;
  templateId: string;
  preset: StandardsPresetId;
  scaleOutSwitchId: string;
  sizes: readonly number[];
  /** Number of GPUs per scalable unit, only where that term is defined by this reference. */
  scalableUnitGpus?: number;
  reference: { title: string; url: string; checkedAt: string };
}

/** GPU quantities are taken from the linked vendor design. Floor layouts use the simulator's planning models. */
export const GPU_EXAMPLES: readonly GpuExample[] = [
  {
    id: 'gb300-nvl72',
    name: 'NVIDIA GB300 NVL72',
    nodeKind: 'tray',
    gpusPerNode: 4,
    rackCatalogId: 'nvidia-gb300-nvl72',
    templateId: 'rack-scale-liquid-du',
    preset: 'orv3-hpr-liquid',
    scaleOutSwitchId: 'nvidia-sn5600',
    sizes: [72, 144, 288, 576],
    reference: {
      title: 'NVIDIA NVL72 AI Factory — Network Logical Architecture',
      url: 'https://docs.nvidia.com/enterprise-reference-architectures/nvl72-ai-factory/latest/network-logical-architecture.html',
      checkedAt: '2026-11-11',
    },
  },
  {
    id: 'dgx-b300',
    name: 'NVIDIA DGX B300',
    nodeKind: 'server',
    gpusPerNode: 8,
    rackCatalogId: 'nvidia-dgx-b300-4x',
    singleNodeRackCatalogId: 'nvidia-dgx-b300-1x',
    templateId: 'std-eia-air-du',
    preset: 'eia-air',
    scaleOutSwitchId: 'nvidia-q3400',
    sizes: [8, 32, 576, 1152, 2304],
    scalableUnitGpus: 576,
    reference: {
      title: 'NVIDIA DGX B300 SuperPOD — Quantum-X800 and AC Power',
      url: 'https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300-xdr/latest/dgx-superpod-architecture.html',
      checkedAt: '2026-11-11',
    },
  },
  {
    id: 'mi355x',
    name: 'AMD Instinct MI355X',
    nodeKind: 'server',
    gpusPerNode: 8,
    rackCatalogId: 'amd-mi355x-dlc-4x',
    singleNodeRackCatalogId: 'amd-mi355x-dlc-1x',
    templateId: 'std-eia-liquid-uqd-du',
    preset: 'eia-liquid-uqd',
    scaleOutSwitchId: 'generic-roce-400',
    sizes: [8, 128, 256, 512, 1024, 2048],
    reference: {
      title: 'AMD Instinct MI3XX Reference Design — Network Design Examples',
      url: 'https://instinct.docs.amd.com/projects/MI3XX-reference/latest/index.html#network-design-examples',
      checkedAt: '2026-11-11',
    },
  },
];

export function findGpuExample(id: unknown) {
  return GPU_EXAMPLES.find((example) => example.id === id);
}

export function gpuExampleSizing(id: GpuExampleId, gpuCount: number) {
  const example = findGpuExample(id);
  if (!example || !example.sizes.includes(gpuCount)) throw new RangeError('Unsupported GPU example size');
  const catalogId = gpuCount === example.gpusPerNode && example.singleNodeRackCatalogId
    ? example.singleNodeRackCatalogId : example.rackCatalogId;
  const rack = findCatalogItem(catalogId);
  if (!rack?.compute?.gpus) throw new Error('GPU example rack is unavailable');
  return {
    catalogId,
    nodes: gpuCount / example.gpusPerNode,
    racks: gpuCount / rack.compute.gpus,
    scalableUnits: example.scalableUnitGpus && gpuCount >= example.scalableUnitGpus ? gpuCount / example.scalableUnitGpus : undefined,
  };
}

export function createGpuExampleProject(id: GpuExampleId, gpuCount: number): Project {
  const example = findGpuExample(id);
  if (!example) throw new RangeError('Unknown GPU example');
  const sizing = gpuExampleSizing(id, gpuCount);
  const project = createEmptyProject({ preset: example.preset });
  project.name = `${example.name} · ${gpuCount} GPU`;
  project.description = `GPU quantity based on ${example.reference.title}. Equipment placement and infrastructure use editable simulation assumptions.`;
  project.planning = { mode: 'reference' };
  project.growth = 'single-build';
  const hall = project.halls[0];
  hall.name = `${example.name} hall`;
  hall.keepouts = [];
  hall.itPowerBudgetKW = 0;
  hall.liquidCoolingBudgetKW = 0;
  hall.airCoolingBudgetKW = 0;
  const scaleOutSwitch = findCatalogItem(example.scaleOutSwitchId)!;
  project.network.scaleOut = {
    ...project.network.scaleOut,
    switchCatalogId: scaleOutSwitch.id,
    fabric: scaleOutSwitch.switch!.fabric,
    spinePlacement: 'central-end',
    separateRoom: false,
  };
  const model = findModelPreset('llama3.1-70b')!;
  project.workloads = [{
    id: 'wl-reference-inference',
    name: 'Llama 3.1 70B inference',
    presetId: model.id,
    kind: 'llm-inference',
    gpuShare: 1,
    durationDays: 30,
    model: { ...presetModelFields(model), seqLen: 2048 },
    inference: {
      requestsPerSec: 1, inputTokens: 2048, outputTokens: 256, ttftSloMs: 2000, tpotSloMs: 50,
      weightPrecision: 'bf16', kvPrecision: 'fp16', disaggregated: false,
      parallelism: { tp: 8, pp: 1, ep: 1, cp: 1, expertMapping: 'shared' },
    },
  }];
  const template = findLayoutTemplate(example.templateId)!;
  const rowsPerPod = sizing.racks === 1 ? 1 : 2;
  const racksPerRow = [12, 9, 8, 6, 4, 3, 2, 1].find((n) => sizing.racks % (rowsPerPod * n) === 0)!;
  const result = autoSizeHall(project, hall.id, {
    templateId: template.id,
    template: {
      ...template.pod,
      gpuRackCatalogId: sizing.catalogId,
      scaleOutSwitchCatalogId: example.scaleOutSwitchId,
      racksPerRow,
      rowsPerPod,
    },
    pods: sizing.racks / (rowsPerPod * racksPerRow),
    services: { spineRacks: 'auto', storageRacks: 1, cpuRacks: 1, mgmtRacks: 1 },
    crahCatalogId: 'crah-generic-400',
    marginM: 1, podsPerWave: 2,
    autoSize: true, rightSize: true, budgets: 'fit',
    crahStrategy: 'perimeter', crahWalls: 'auto', servicesZone: 'auto',
    grid: { auto: true, orientation: 'x', columns: 1 },
  });
  if (!result.ok || result.analysis.summary.gpus !== gpuCount) throw new Error('GPU example generation did not preserve the selected quantity');
  project.standards = inferProfile(project);
  project.notes = [{
    id: 'gpu-example-basis',
    section: 'overview',
    title: 'GPU reference and simulation assumptions',
    body: `${example.name}: ${gpuCount} GPUs, ${sizing.nodes} ${example.nodeKind}s, ${sizing.racks} compute racks. GPU quantity reference: ${example.reference.title} (${example.reference.url}), checked ${example.reference.checkedAt}. Rack occupancy, aisles, services, cooling equipment and workload request rate are editable simulation inputs. This generated floor layout uses the simulator's network and infrastructure models.`,
  }];
  return project;
}
