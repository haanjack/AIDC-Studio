import { findCatalogItem } from '../../catalog/catalog.ts';
import {resolveCatalog,withCatalog} from '../../catalog/registry.ts';
import { createEmptyProject } from '../../collab/projects.ts';
import type { Project } from '../../model/types.ts';
import {DEFAULT_STORAGE_REQUIREMENTS,sizeStorage} from '../../engines/storage.ts';
import { NVL72_ENTERPRISE_WIRING } from '../../model/referenceWiring.ts';
import { inferProfile } from '../../model/upgrade.ts';
import type { StandardsPresetId } from '../../standards/types.ts';
import { defaultInferenceWorkload } from '../../workload/defaults.ts';
import { inferenceMemoryEstimate, inferenceModelParallelGroupGpus, inferenceReplicaGpus } from '../../workload/inference.ts';
import { autoSizeHall } from '../autosize.ts';
import { findLayoutTemplate } from '../templates/index.ts';
import { MI355X_DLC_DEFAULT_RACK } from './platforms.ts';
import { additionalGpuExamples, AMD_CLUSTER_EXAMPLES, DRIVENETS_CLUSTER_EXAMPLES, GALAXY_TORUS_EXAMPLE, NVIDIA_CLUSTER_EXAMPLES } from './acceleratorExamples.ts';
import { applyGalaxyTorus } from './galaxyTorus.ts';
import { saveScalableUnit, scalableUnitDraft, tagScalableUnits } from '../../planning/scalableUnits.ts';
import { b300ReferenceBom, gb300ReferenceBom } from '../../planning/vendorSuBom.ts';
import type { PodAccelerator } from '../generate.ts';

export type GpuExampleId =
  | 'gb200-nvl72' | 'gb300-nvl72' | 'vr-nvl72' | 'dgx-b300' | 'mi355x' | 'mi355x-amd' | 'helios-mi455x'
  | 'dgx-h100-superpod' | 'dgx-h200-superpod' | 'dgx-b200-superpod' | 'dgx-b300-spectrum' | 'gb200-superpod' | 'gb300-superpod'
  | 'vr-nvl72-xdr' | 'vr-nvl72-spectrum' | 'rubin-nvl8-superpod' | 'vr-nvl72-lpx'
  | 'mi300x' | 'mi325x' | 'mi350x' | 'mi355x-ese' | 'mi355x-fse'
  | 'hgx-h100-air-4x' | 'hgx-h200-air-4x' | 'hgx-b200-air-4x' | 'hgx-b300-air-4x'
  | 'tenstorrent-galaxy-torus';

/** Public AMD–Arista whitepaper, pp. 8–9. The last row is its stated extension, not a separately drawn BOM. */
export const HELIOS_CLUSTER_SCALES = [
  {gpus:216,podRacks:3,planes:2,planesPerNic:1,leafSwitchId:'broadcom-th6-128x800',spineSwitchId:undefined,figure:'10',extension:false},
  {gpus:6912,podRacks:3,planes:2,planesPerNic:1,leafSwitchId:'broadcom-th6-128x800',spineSwitchId:undefined,figure:'10',extension:false},
  {gpus:31104,podRacks:3,planes:2,planesPerNic:1,leafSwitchId:'broadcom-th6-128x800',spineSwitchId:'arista-7816lr4-576x800',figure:'11',extension:false},
  {gpus:1008,podRacks:14,planes:8,planesPerNic:4,leafSwitchId:'generic-th6-512x200',spineSwitchId:undefined,figure:'12',extension:false},
  {gpus:129024,podRacks:14,planes:8,planesPerNic:4,leafSwitchId:'generic-th6-512x200',spineSwitchId:undefined,figure:'12',extension:false},
  {gpus:580608,podRacks:14,planes:8,planesPerNic:4,leafSwitchId:'generic-th6-512x200',spineSwitchId:'generic-ai-spine-2304x200',figure:'12',extension:true},
] as const;

const HELIOS_SU_GPU_COUNT = 1008;
const HELIOS_SU_STUDY_SIZES = [4,6,8].map(count=>count*HELIOS_SU_GPU_COUNT);

export interface GpuExample {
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
  networkRacksPerPod?: number;
  planes?: number;
  planesPerNic?: number;
  closWiring?: Project['network']['scaleOut']['closWiring'];
  accessPlacement?: Project['network']['scaleOut']['accessPlacement'];
  oversubscription?: number;
  accelerator?: 'other';
  referenceKind?: 'architecture' | 'equipment-spec' | 'planning-study';
  companionRack?: PodAccelerator;
  reference: { title: string; url: string; checkedAt: string };
}

/** Vendor quantities and clearly labeled SU planning studies use the simulator’s floor-layout models. */
export const GPU_EXAMPLES: readonly GpuExample[] = [
  {
    id: 'gb300-nvl72',
    name: 'NVIDIA GB300 NVL72',
    nodeKind: 'tray',
    gpusPerNode: 4,
    rackCatalogId: 'nvidia-gb300-nvl72',
    templateId: 'rack-scale-liquid-du',
    preset: 'orv3-hpr-liquid',
    scaleOutSwitchId: 'nvidia-sn5600-128x400',
    scalableUnitGpus: 72, planes: 2, planesPerNic: 2,
    closWiring: NVL72_ENTERPRISE_WIRING,
    accessPlacement: 'management-top',
    sizes: [72, 144, 288, 576],
    reference: {
      title: 'NVIDIA NVL72 AI Factory — Network Logical Architecture',
      url: 'https://docs.nvidia.com/enterprise-reference-architectures/nvl72-ai-factory/latest/network-logical-architecture.html',
      checkedAt: '2026-11-11',
    },
  },
  {
    id: 'gb200-nvl72', name: 'NVIDIA DGX GB200 NVL72', nodeKind: 'tray', gpusPerNode: 4,
    rackCatalogId: 'nvidia-gb200-nvl72', templateId: 'rack-scale-liquid-du', preset: 'orv3-hpr-liquid',
    scaleOutSwitchId: 'nvidia-qm9700', accessPlacement: 'management-top', sizes: [72, 144, 576],
    scalableUnitGpus: 576,
    reference: { title: 'NVIDIA DGX GB200 NVL72 hardware and SuperPOD reference', url: 'https://docs.nvidia.com/dgx-superpod/reference-architecture-scalable-infrastructure-gb200/latest/dgx-superpod-components.html', checkedAt: '2026-11-20' },
  },
  {
    id: 'vr-nvl72', name: 'NVIDIA DGX Vera Rubin NVL72', nodeKind: 'tray', gpusPerNode: 4,
    rackCatalogId: 'nvidia-vr-nvl72-dual-800', templateId: 'rack-scale-liquid-du', preset: 'orv3-hpr-liquid',
    scaleOutSwitchId: 'nvidia-q3400', planes: 2, accessPlacement: 'management-top', sizes: [72, 144, 576],
    scalableUnitGpus: 576,
    reference: { title: 'NVIDIA DGX Vera Rubin NVL72 Hardware Guide', url: 'https://docs.nvidia.com/dgx/dgxvr-user-guide/hardware.html', checkedAt: '2026-11-20' },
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
    sizes: [8, 32, 576, 1152, 2304, 4608],
    closWiring: { uniformSpineLinks: true },
    scalableUnitGpus: 576,
    planes: 1,
    reference: {
      title: 'NVIDIA DGX B300 SuperPOD — Quantum-X800 and AC Power',
      url: 'https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300-xdr/latest/dgx-superpod-architecture.html',
      checkedAt: '2026-11-11',
    },
  },
  {
    id: 'mi355x-amd',
    name: 'AMD Instinct MI355X · MI3XX Reference',
    nodeKind: 'server', gpusPerNode: 8, rackCatalogId: MI355X_DLC_DEFAULT_RACK,
    singleNodeRackCatalogId: 'amd-mi355x-dlc-1x', templateId: 'std-eia-liquid-uqd-du',
    preset: 'eia-liquid-uqd', scaleOutSwitchId: 'generic-roce-400',
    sizes: [8, 64, 128, 256, 512, 1024, 2048, 4096, 6144, 8192],
    reference: {
      title: 'AMD Instinct MI3XX Reference Design · single switch, modular chassis and scheduled Rail',
      url: 'https://instinct.docs.amd.com/projects/MI3XX-reference/latest/index.html#network-design-examples',
      checkedAt: '2026-12-22',
    },
  },
  {
    id: 'mi355x',
    referenceKind: 'planning-study',
    name: 'AMD Instinct MI355X',
    nodeKind: 'server',
    gpusPerNode: 8,
    rackCatalogId: MI355X_DLC_DEFAULT_RACK,
    singleNodeRackCatalogId: 'amd-mi355x-dlc-1x',
    templateId: 'std-eia-liquid-uqd-du',
    preset: 'eia-liquid-uqd',
    scaleOutSwitchId: 'generic-roce-400',
    oversubscription: 1 / 1.16,
    sizes: [8, 128, 256, 512, 1024, 2048, 4096, 8192],
    reference: {
      title: 'AMD Instinct MI3XX Reference Design — Network Design Examples',
      url: 'https://instinct.docs.amd.com/projects/MI3XX-reference/latest/index.html#network-design-examples',
      checkedAt: '2026-11-18',
    },
  },
  {
    id: 'helios-mi455x',
    name: 'AMD Helios MI455X',
    nodeKind: 'tray',
    gpusPerNode: 4,
    rackCatalogId: 'amd-helios-mi455x-2nic',
    templateId: 'wide-rackscale-liquid-du',
    preset: 'orw-liquid-sidecar',
    scaleOutSwitchId: 'broadcom-th6-128x800',
    sizes: [72, 216, HELIOS_SU_GPU_COUNT, ...HELIOS_SU_STUDY_SIZES, 6912, 31104, 129024].sort((a,b)=>a-b),
    networkRacksPerPod: 3,
    planes: 2,
    reference: {
      title: 'AMD–Arista Helios cluster references (Figures 10–12)',
      url: 'https://docs.amd.com/api/khub/documents/5svVJKgHvyQcE2iFkT0AfA/content',
      checkedAt: '2026-11-18',
    },
  },
  ...NVIDIA_CLUSTER_EXAMPLES,
  ...AMD_CLUSTER_EXAMPLES,
  ...DRIVENETS_CLUSTER_EXAMPLES,
  ...additionalGpuExamples(),
  GALAXY_TORUS_EXAMPLE,
];

export function findGpuExample(id: unknown) {
  return GPU_EXAMPLES.find((example) => example.id === id);
}

/** Default fabric for an exact reference rack, without inferring a vendor topology for adjacent models. */
export function findGpuReferenceForRack(catalogId: string) {
  return GPU_EXAMPLES.find(example => (example.referenceKind === undefined || example.referenceKind === 'architecture') &&
    (example.rackCatalogId === catalogId || example.singleNodeRackCatalogId === catalogId));
}

// AMD MI3XX Rail examples have 32–36 nodes per SU. Use 32 nodes to
// fill four 8-server racks. Smaller single-switch examples precede a full SU.
const MI355X_REFERENCE_SU_GPUS = 32 * 8;
function mi355xReference(gpus: number) {
  const leafSwitchId = gpus <= 128 ? 'generic-roce-400'
    : gpus === 256 ? 'arista-7804r4-400g' : gpus === 512 ? 'arista-7808r4-400g'
    : gpus === 1024 ? 'arista-7816lr4-400g' : 'drivenets-5300r';
  return {leafSwitchId, scalableUnits: gpus >= MI355X_REFERENCE_SU_GPUS ? gpus / MI355X_REFERENCE_SU_GPUS : undefined, scheduled: gpus >= 2048};
}

export function gpuExampleSizing(id: GpuExampleId, gpuCount: number) {
  const example = findGpuExample(id);
  if (!example || !example.sizes.includes(gpuCount)) throw new RangeError('Unsupported GPU example size');
  const catalogId = gpuCount === example.gpusPerNode && example.singleNodeRackCatalogId
    ? example.singleNodeRackCatalogId : example.rackCatalogId;
  const rack = findCatalogItem(catalogId);
  if (!rack?.compute?.gpus) throw new Error('GPU example rack is unavailable');
  const racks=gpuCount/rack.compute.gpus;
  const amd = id === 'mi355x-amd' ? mi355xReference(gpuCount) : undefined;
  const suStudy=id==='helios-mi455x'&&HELIOS_SU_STUDY_SIZES.includes(gpuCount);
  return {
    catalogId,
    nodes: gpuCount / example.gpusPerNode,
    ...(amd ? {amd} : {}),
    racks,
    clusterScale: id==='helios-mi455x' ? HELIOS_CLUSTER_SCALES.find(scale=>scale.gpus===(suStudy?HELIOS_SU_GPU_COUNT:gpuCount)) : undefined,
    ...(suStudy?{suStudy:true as const}:{}),
    scalableUnits: amd ? amd.scalableUnits : suStudy?gpuCount/HELIOS_SU_GPU_COUNT:example.scalableUnitGpus && gpuCount % example.scalableUnitGpus === 0 ? gpuCount / example.scalableUnitGpus : undefined,
  };
}

export function createGpuExampleProject(id: GpuExampleId, gpuCount: number): Project {
  const example = findGpuExample(id);
  if (!example) throw new RangeError('Unknown GPU example');
  const sizing = gpuExampleSizing(id, gpuCount);
  const cluster = sizing.clusterScale;
  const scaleOutSwitchId=sizing.amd?.leafSwitchId??cluster?.leafSwitchId??example.scaleOutSwitchId;
  const planes=cluster?.planes??example.planes;
  const podRacks=cluster?.podRacks??example.networkRacksPerPod;
  const splitHeliosAisle = id === 'helios-mi455x' && (sizing.racks === 14||sizing.suStudy) && podRacks === 14;
  const aisleRacks = splitHeliosAisle ? podRacks / 2 : podRacks;
  const project = createEmptyProject({ preset: example.preset });
  if (id === 'helios-mi455x') project.cooling.tcsPlanningMode = 'helios-duty-zones';
  const acceleratorName = example.accelerator ? 'accelerators' : 'GPU';
  project.name = `${example.name} · ${gpuCount} ${acceleratorName}`;
  const planningBasis = sizing.suStudy?'Planning study using repeated 1,008-GPU Helios scalable units':example.referenceKind === 'equipment-spec' ? 'Planning configuration from public equipment specifications'
    : example.referenceKind === 'planning-study' ? 'Planning study inspired by ' + example.reference.title
    : 'Configuration based on ' + example.reference.title;
  project.description = `${planningBasis}. Facility and workload inputs are editable.`;
  project.planning = { mode: 'reference' };
  project.growth = 'single-build';
  const hall = project.halls[0];
  hall.name = `${example.name} hall`;
  hall.keepouts = [];
  hall.itPowerBudgetKW = 0;
  hall.liquidCoolingBudgetKW = 0;
  hall.airCoolingBudgetKW = 0;
  const scaleOutSwitch = findCatalogItem(scaleOutSwitchId)!;
  project.network.scaleOut = {
    ...project.network.scaleOut,
    switchCatalogId: scaleOutSwitch.id,
    ...(example.closWiring ? {closWiring: {...example.closWiring}} : {}),
    ...(splitHeliosAisle ? {closWiring: {...example.closWiring, racksPerLeafGroup: podRacks}} : {}),
    fabric: scaleOutSwitch.switch!.fabric,
    spinePlacement: sizing.suStudy?'central-center':'central-end',
    separateRoom: false,
    ...(sizing.amd ? sizing.amd.scheduled ? {
      topology: 'rail-optimized' as const, tiers: 2 as const, spineSwitchCatalogId: 'drivenets-9300f',
      closWiring: {racksPerLeafGroup: 4},
    } : {
      topology: 'leaf-spine' as const, tiers: 'auto' as const,
      closWiring: {singleChassis: true, racksPerLeafGroup: sizing.racks},
    } : {}),
    ...(id==='mi355x-fse'?{topology:'leaf-spine' as const,tiers:2 as const}:{}),
    ...(planes ? { planes, planesPerNic:cluster?.planesPerNic??example.planesPerNic??1, spineSwitchCatalogId:cluster?.spineSwitchId, topology: 'rail-optimized' } : {}),
    accessPlacement: example.accessPlacement === 'rack-top' ? 'rack-top' : 'reference',
    ...(example.oversubscription ? { oversubscription: example.oversubscription } : {}),
  };
  if (example.accessPlacement === 'management-top' && sizing.catalogId.startsWith('nvidia-')) project.network.oob.switchCatalogId = 'nvidia-sn2201';
  if (planes) project.network.addressing = { ...project.network.addressing, planes };
  if (id==='helios-mi455x'&&gpuCount>=31104) project.cableExtensions=[
    {id:'helios-smf-100-fr',kind:'smf',name:'100G SMF optical link (2 km, estimate)',gbps:100,minReachM:1,maxReachM:2000,cableUSD:60,cableUSDPerM:1.2,transceiverUSD:600,transceiverW:4.5,latencyNsPerM:4.9,source:'estimate'},
    {id:'helios-smf-200-fr',kind:'smf',name:'200G logical SMF channel (2 km, estimate)',gbps:200,minReachM:1,maxReachM:2000,cableUSD:80,cableUSDPerM:1.5,transceiverUSD:800,transceiverW:6,latencyNsPerM:4.9,source:'estimate'},
    {id:'helios-oob-fiber-extension',kind:'smf',name:'1G OOB fiber extension with media converters (2 km, estimate)',gbps:1,minReachM:1,maxReachM:2000,cableUSD:100,cableUSDPerM:1.2,transceiverUSD:300,transceiverW:5,latencyNsPerM:4.9,source:'estimate'},
  ];
  const rack=findCatalogItem(sizing.catalogId)!;
  const storageRequirements={...DEFAULT_STORAGE_REQUIREMENTS,datasetTB:100,replicas:2,concurrentJobs:Math.ceil(gpuCount/576),readGBpsPerJob:4};
  const storageFabric=(rack.compute?.storagePorts??0)>0?'storage':'frontend';
  const storageRacks=sizeStorage(storageRequirements,undefined,storageFabric)!.racks;
  const workload = defaultInferenceWorkload('wl-reference-inference');
  const parallelism = workload.inference!.parallelism!;
  const memory = rack.compute && inferenceMemoryEstimate(
    workload, 'aggregated', parallelism, rack.compute.gpuMemoryGB, rack.compute.scaleUp.domainSize,
  );
  if (memory?.minimumTp && !memory.fits && rack.compute) {
    // Keep the TP/EP group within the node when the same GPU budget can
    // hold the model by splitting its layers between pipeline stages.
    const wide = { ...parallelism, tp: memory.minimumTp };
    const { gpuMemoryGB, scaleUp } = rack.compute;
    const stages = inferenceReplicaGpus(wide) / inferenceReplicaGpus(parallelism);
    const pipelined = { ...parallelism, pp: parallelism.pp * stages };
    const usePipeline = memory.minimumTp > scaleUp.domainSize && Number.isInteger(stages)
      && inferenceModelParallelGroupGpus(pipelined) <= scaleUp.domainSize && pipelined.pp <= workload.model.layers
      && inferenceMemoryEstimate(workload, 'aggregated', pipelined, gpuMemoryGB, scaleUp.domainSize)?.fits;
    Object.assign(parallelism, usePipeline ? pipelined : wide);
  }
  project.workloads = [workload];
  const template = findLayoutTemplate(example.templateId)!;
  const racksPerSU = sizing.scalableUnits ? sizing.racks / sizing.scalableUnits : undefined;
  const singleNetworkPod=!!podRacks&&sizing.racks===podRacks&&podRacks>1;
  const rowsPerPod = splitHeliosAisle?2:racksPerSU===1 || sizing.racks===1 || (podRacks&&!singleNetworkPod) ? 1 : 2;
  const racksPerRow = splitHeliosAisle?Math.ceil(aisleRacks!/rowsPerPod):racksPerSU ? Math.ceil(racksPerSU/rowsPerPod) : id==='mi355x-fse'?Math.min(8,sizing.racks/2):aisleRacks ? Math.ceil(Math.min(sizing.racks, aisleRacks)/rowsPerPod)
    : [12, 9, 8, 6, 4, 3, 2, 1].find((n) => sizing.racks % (rowsPerPod * n) === 0)!;
  const result = withCatalog(resolveCatalog(project),()=>autoSizeHall(project, hall.id, {
    templateId: template.id,
    template: {
      ...template.pod,
      gpuRackCatalogId: sizing.catalogId,
      scaleOutSwitchCatalogId: scaleOutSwitchId,
      racksPerRow,
      rowsPerPod,
      ...(example.companionRack ? { accelerators: [{ ...example.companionRack }] } : {}),
      ...(example.oversubscription ? { oversubscription: example.oversubscription } : {}),
      ...(rowsPerPod===2&&((splitHeliosAisle?aisleRacks:racksPerSU)??(singleNetworkPod?aisleRacks??sizing.racks:0))%2?{shortSecondRow:true}:{}),
    },
    pods: sizing.suStudy?sizing.scalableUnits!*2:sizing.scalableUnits ?? (singleNetworkPod ? sizing.racks / aisleRacks! : sizing.racks / (rowsPerPod * racksPerRow)),
    services: { spineRacks: 'auto', storageRacks, cpuRacks: 1, mgmtRacks: 1 },
    crahCatalogId: 'crah-generic-400',
    facilityAirAllowanceKW:sizing.racks>=96?sizing.racks*(rack.power?.nameplateKW??0)*.07:0,
    marginM: sizing.suStudy?2:1, podsPerWave: 2,
    autoSize: true, rightSize: true, budgets: 'fit',
    crahStrategy: 'perimeter', crahWalls: 'auto', servicesZone: 'row-ends', reserveServicePositions: false,
    grid: { auto: !splitHeliosAisle, orientation: 'x', columns: sizing.suStudy?4:1 },
  }));
  if (!result.ok || result.analysis.summary.gpus !== gpuCount) throw new Error('GPU example generation did not preserve the selected quantity');
  if(id==='tenstorrent-galaxy-torus')applyGalaxyTorus(project,example.reference.url);
  if(id!=='helios-mi455x'&&(rack.cooling?.liquidFraction??0)>0){
    const cdus=project.equipment.filter(e=>findCatalogItem(e.catalogId)?.category==='cdu');
    const standby=sizing.racks===1?cdus.slice(1).map(e=>e.id):[];
    if(standby.length)project.cooling.tcsReserveCdusPerLoop=standby.length;
    // Each four-rack MI3XX unit repeats the same pair of two-rack rows.
    // Size the headers for that loop, independent of the number of units.
    const mi3xxLoop = !!sizing.amd && racksPerSU === 4;
    const pumpSpeedPct=mi3xxLoop ? 42
      :sizing.amd && sizing.racks === 1 && sizing.nodes > 1 ? 50
      :id.startsWith('mi355x')?(sizing.racks===1?40:46)
      :id==='vr-nvl72-xdr'&&(gpuCount===2304||gpuCount===10368)?58
      :sizing.racks===1?65:60;
    if(id==='mi355x-ese'||id==='mi355x-fse'||mi3xxLoop||(id==='mi355x'&&gpuCount===256))project.cooling.tcsDesignVelocityMs=1.9;
    project.cooling.hydraulics={...project.cooling.hydraulics,pumpSpeedPct,...(standby.length?{offlineCduIds:standby}:{})};
    project.notes.push({id:'reference-hydraulic-basis',section:'cooling',title:'Sample CDU operating point',
      body:`The water-network study uses a ${pumpSpeedPct}% pump speed planning setpoint.${standby.length?' One CDU runs on the single-rack loop and the additional CDU is reserved for standby.':''} Flow, velocity and heat removal are evaluated against the installed rack profile.`});
  }
  project.standards = inferProfile(project);
  if(racksPerSU || example.companionRack){
    const plan=scalableUnitDraft(project,hall.id);
    const vendorBom=id==='dgx-b300'?b300ReferenceBom(sizing.scalableUnits!):id==='gb300-superpod'?gb300ReferenceBom(sizing.scalableUnits!):undefined;
    const services = example.companionRack ? {
      storage: { ...plan.services.storage, perUnit: storageRacks, shared: 0 },
      cpu: { ...plan.services.cpu, perUnit: 1, shared: 0 },
      management: { ...plan.services.management, perUnit: 1, shared: 0 },
    } : plan.services;
    saveScalableUnit(project,{...plan,name:example.name,count:sizing.scalableUnits??1,computeRacks:racksPerSU??sizing.racks,services,
      ...(vendorBom?{vendorBom}:{})});
    tagScalableUnits(project,hall.id);
  }
  // autoSizeHall replaces hall objects when applying its result.
  project.halls[0].storageRequirements=storageRequirements;
  project.notes.unshift({
    id: 'gpu-example-basis',
    section: 'overview',
    title: 'Accelerator configuration and simulation assumptions',
    body: `${example.name}: ${gpuCount} ${acceleratorName}, ${sizing.nodes} ${example.nodeKind}s, ${sizing.racks} compute racks. ${example.reference.title} (${example.reference.url}), checked ${example.reference.checkedAt}. ${racksPerSU?`Each modelled SU uses ${racksPerSU} compute racks. `:''}Rack placement, services, cooling and workloads are editable. Fabric uses AIDC Studio's port-sizing and routing model. The model does not include every OEM SKU, optic or software feature. DGX H100/B200 capacities omit reserved fabric-management slots when present in a vendor build.`,
  });
  if (sizing.amd) project.notes.push({
    id: 'mi355x-fabric-basis', section: 'overview', title: 'AMD MI3XX network design examples',
    body: sizing.amd.scheduled
      ? sizing.amd.scalableUnits + ' SUs of 32 hosts. Eight Jericho3-AI leaves per SU, shared Ramon3 fabric. DriveNets switch profiles approximate the port budget. These are not an OEM bill of materials.'
      : (sizing.amd.scalableUnits ? sizing.amd.scalableUnits + ' SU(s) of 32 hosts, ' : 'Single-switch design, ') + sizing.nodes + ' hosts on one ' + scaleOutSwitch.model + '. One logical 400G port per GPU. Internal chassis stages are not external leaf switches. Power and cooling are planning estimates.',
  });
  if (id==='helios-mi455x') project.notes.push({
    id: 'helios-planning-basis', section: 'overview', title: 'Helios power capacity and network assumptions',
    body: `Each network rail pod has up to ${podRacks} compute racks (${podRacks!*72} GPUs). ${planes} independent planes at ${800/(cluster?.planesPerNic??1)}G use two physical NICs per GPU, ${cluster?.planesPerNic??1} plane(s) per NIC, four rails per plane per 4-GPU tray. ${cluster ? `AMD–Arista Figure ${cluster.figure}${sizing.suStudy?' 1,008-GPU SU fabric as a planning basis':''}${cluster.extension?' extension limit (derived modular spine port budget)':''}. `:''}Switch classes approximate the reference port budget, not a validated OEM/optic BOM. Shared NIC, cabinet and power failures and MRC performance are not simulated. Rack power (245 kW nameplate / 225 kW typical), cooling, price and spatial parameters are editable planning assumptions. Public reference validation was ongoing; simulated throughput is not a measured Helios benchmark.`,
  });
  if (example.companionRack) project.notes.push({
    id: 'rubin-lpx-study-basis', section: 'overview', title: 'Rubin and LPX inference planning study',
    body: 'NVIDIA describes Rubin GPU prefill and attention with LPX executing latency-sensitive feed-forward or MoE work. Nebius announced the pairing: https://nebius.com/blog/posts/nvidia-groq-3-lpx-nebius-token-factory. This study uses four Rubin NVL72 racks and two LPX racks, one generic CPU rack, one generic all-flash rack and one management rack. The rack ratio, external LPX ports, power and flow are planning assumptions. The fabric model lists external ports and cables. Workload results cover Rubin GPUs only. LPX decode acceleration, GPU–LPU activations, Dynamo scheduling and STX/CMX behavior are outside the workload model.',
  });
  if(example.accelerator)project.notes.push({
    id:'accelerator-io-basis',section:'network',title:'Accelerator I/O and performance basis',
    body:'The Rev C 8×16 torus uses the 48 direct ports pairs from the published cable table. Cable lengths are planned for this hall. Network metrics describe external links between Galaxy servers; internal ASIC hops and TT-Fabric firmware are outside the model. Independent inference replicas are analytical sizing runs.',
  });
  project.notes.push({id:'gpu-example-storage-basis',section:'overview',title:'Storage provisioning scope',body:`Planning assumption: a 100 TB dataset, two copies, and 4 GB/s of read traffic for each group of up to 576 accelerators. ${storageRacks} all-flash racks are placed from these inputs, including their power, cooling, costs and ports. The ${storageFabric} fabric carries the planned storage traffic. Adjust the demand for actual datasets, checkpoint traffic and jobs.`});
  if(sizing.racks>=96)project.notes.push({id:'reference-facility-air',section:'cooling',title:'Air-side facility allowance',body:'The auto layout adds 7% of compute nameplate input to the air-side cooling allowance for electrical conversion, pumps and auxiliary loads. The energy study calculates those loads from the selected operating scenario.'});
  if(project.cableExtensions)project.notes.push({id:'helios-long-reach',section:'network',title:'Large-cluster optical planning assumptions',body:'This floor study adds project-local 100G/200G SMF links with 2km reach and 1G fiber extensions including media converters for long OOB runs. Cable/optics and converter power/cost are estimates; copper patch leads and converter enclosure placement are not individually drawn. Select actual transceivers, fanout assemblies and local management switches before deployment. Logical 200G channels do not constitute a validated optic BOM.'});
  return project;
}
