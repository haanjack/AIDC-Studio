import { findCatalogItem } from '../../catalog/catalog.ts';
import type { GpuExample } from './gpuExamples.ts';
import { GROQ_LPX_RACK } from './platforms.ts';

const checkedAt = '2026-11-19';
const nvidia = 'https://docs.nvidia.com';
const amd = 'https://instinct.docs.amd.com/projects/MI3XX-reference/latest/index.html#network-design-examples';
const driveNets = 'https://docs.amd.com/v/u/en-US/AMD_Instinct_AMD-DriveNets_System_Reference_Architecture_RF-72513';
const air = { nodeKind: 'server', gpusPerNode: 8, templateId: 'std-eia-air-du', preset: 'eia-air' } as const;
const liquid = { templateId: 'std-eia-liquid-uqd-du', preset: 'eia-liquid-uqd' } as const;
const nvl = { nodeKind: 'tray', gpusPerNode: 4, templateId: 'rack-scale-liquid-du', preset: 'orv3-hpr-liquid', accessPlacement: 'management-top' } as const;
const ndr = 'nvidia-qm9700';
const xdr = 'nvidia-q3400';

export const NVIDIA_CLUSTER_EXAMPLES: readonly GpuExample[] = [
  { ...nvl, id: 'vr-nvl72-lpx', name: 'NVIDIA Vera Rubin NVL72 + Groq 3 LPX', rackCatalogId: 'nvidia-vr-nvl72-dual-800',
    scaleOutSwitchId: 'nvidia-sn5600', sizes: [288], planes: 1, referenceKind: 'planning-study',
    companionRack: { slotId: 'lpx', catalogId: GROQ_LPX_RACK, racksPerDu: 2 },
    reference: { title: 'NVIDIA Vera Rubin POD architecture', url: 'https://developer.nvidia.com/blog/nvidia-vera-rubin-pod-seven-chips-five-rack-scale-systems-one-ai-supercomputer/', checkedAt: '2026-11-20' } },
  { ...air, id: 'dgx-h100-superpod', name: 'NVIDIA DGX H100 SuperPOD', rackCatalogId: 'nvidia-dgx-h100-4x',
    scaleOutSwitchId: ndr, sizes: [256, 512, 1024], scalableUnitGpus: 256, planes: 1,
    reference: { title: 'NVIDIA DGX H100 SuperPOD · 32-server SU design capacity', url: nvidia+'/dgx-superpod/reference-architecture-scalable-infrastructure-h100/latest/dgx-superpod-architecture.html', checkedAt } },
  { ...air, id: 'dgx-h200-superpod', name: 'NVIDIA DGX H200 SuperPOD', rackCatalogId: 'nvidia-dgx-h200-4x',
    scaleOutSwitchId: ndr, sizes: [256, 512, 1024], scalableUnitGpus: 256, planes: 1,
    reference: { title: 'NVIDIA DGX H200 SuperPOD · 32-server SU design capacity', url: nvidia+'/dgx-superpod/reference-architecture-scalable-infrastructure-h200/latest/dgx-superpod-components.html', checkedAt } },
  { ...air, id: 'dgx-b200-superpod', name: 'NVIDIA DGX B200 SuperPOD', rackCatalogId: 'nvidia-dgx-b200-2x',
    scaleOutSwitchId: ndr, sizes: [256, 512, 1024], scalableUnitGpus: 256, planes: 1,
    reference: { title: 'NVIDIA DGX B200 SuperPOD · 32-server SU design capacity', url: nvidia+'/dgx-superpod/reference-architecture-scalable-infrastructure-b200/latest/dgx-superpod-components.html', checkedAt } },
  { ...air, id: 'dgx-b300-spectrum', name: 'NVIDIA DGX B300 Spectrum-X/DC SuperPOD', rackCatalogId: 'nvidia-dgx-b300-dc-4x',
    scaleOutSwitchId: 'nvidia-sn5600', sizes: [512, 1024, 2048, 4096], scalableUnitGpus: 512, planes: 2,
    reference: { title: 'NVIDIA DGX B300 Spectrum-X/DC · 64-server SU', url: nvidia+'/dgx-superpod/reference-architecture/scalable-infrastructure-b300/latest/network-fabrics.html', checkedAt } },
  { ...nvl, id: 'gb200-superpod', name: 'NVIDIA DGX GB200 SuperPOD', rackCatalogId: 'nvidia-gb200-nvl72',
    scaleOutSwitchId: ndr, sizes: [576, 1152, 2304, 4608, 9216], scalableUnitGpus: 576, planes: 1,
    reference: { title: 'NVIDIA DGX GB200 SuperPOD · 8-rack SU and larger topologies', url: nvidia+'/dgx-superpod/reference-architecture-scalable-infrastructure-gb200/latest/network-fabrics.html', checkedAt } },
  { ...nvl, id: 'gb300-superpod', closWiring: { uniformSpineLinks: true }, name: 'NVIDIA DGX GB300 XDR SuperPOD', rackCatalogId: 'nvidia-gb300-nvl72',
    scaleOutSwitchId: xdr, sizes: [576, 1152, 2304, 4608, 9216], scalableUnitGpus: 576, planes: 1,
    reference: { title: 'NVIDIA DGX GB300 SuperPOD · Figure 8 and Table 3', url: nvidia+'/pdf/dgx-spod-gb300-ra.pdf', checkedAt } },
  { ...nvl, id: 'vr-nvl72-xdr', name: 'NVIDIA Vera Rubin NVL72 XDR SuperPOD', rackCatalogId: 'nvidia-vr-nvl72-dual-800',
    scaleOutSwitchId: xdr, sizes: [576, 1152, 2304, 4608, 10368], scalableUnitGpus: 576, planes: 2,
    reference: { title: 'NVIDIA Vera Rubin NVL72 InfiniBand · 8-rack SU and Table 3', url: nvidia+'/dgx-superpod-reference-architecture-with-dgx-vera-rubin-nvl72.pdf', checkedAt } },
  { ...nvl, id: 'vr-nvl72-spectrum', name: 'NVIDIA Vera Rubin NVL72 Spectrum-X SuperPOD', rackCatalogId: 'nvidia-vr-nvl72-dual-800',
    scaleOutSwitchId: 'nvidia-sn6600', sizes: [216, 432, 864, 1080, 1728, 6912], scalableUnitGpus: 216, planes: 2,
    reference: { title: 'NVIDIA Vera Rubin NVL72 Spectrum-X · Figure 5 three-rack network SU', url: nvidia+'/dgx-superpod-spectrum-x-reference-architecture-with-dgx-vera-rubin-nvl72.pdf', checkedAt } },
  { ...air, ...liquid, id: 'rubin-nvl8-superpod', name: 'NVIDIA DGX Rubin NVL8 PS SuperPOD', rackCatalogId: 'nvidia-rubin-nvl8-8x',
    scaleOutSwitchId: xdr, sizes: [576, 1152, 2304, 4608, 9216], scalableUnitGpus: 576, planes: 1,
    reference: { title: 'NVIDIA DGX Rubin NVL8 PS SuperPOD · 72-server SU', url: nvidia+'/dgx-superpod/reference-architecture/scalable-infrastructure-rubinx86/latest/dgx-superpod-architecture.html', checkedAt } },
];

export const AMD_CLUSTER_EXAMPLES: readonly GpuExample[] = ([
  { id: 'mi300x', name: 'AMD Instinct MI300X', rackCatalogId: 'amd-mi300x-air-4x', sizes: [256, 1024, 2048, 4096, 8192], scalableUnitGpus: 256 },
  { id: 'mi325x', name: 'AMD Instinct MI325X', rackCatalogId: 'amd-mi325x-air-3x', sizes: [192, 768, 1536, 3072, 6144] },
  { id: 'mi350x', name: 'AMD Instinct MI350X', rackCatalogId: 'amd-mi350x-air-3x', sizes: [192, 768, 1536, 3072, 6144] },
] as const).map(example=>({
  ...air,...example,scaleOutSwitchId:'generic-roce-400',
  referenceKind:'equipment-spec',
  reference:{title:'AMD MI3XX network guide · rack-aligned planning sizes',url:amd,checkedAt},
}));

export const DRIVENETS_CLUSTER_EXAMPLES: readonly GpuExample[] = [
  { ...air,...liquid,id:'mi355x-ese',name:'AMD MI355X · DriveNets ESE',rackCatalogId:'amd-mi355x-dlc-4x',
    scaleOutSwitchId:'drivenets-2500s',sizes:[1024,2048,4096,8192],scalableUnitGpus:512,planes:1,
    reference:{title:'AMD–DriveNets RF-72513 · Table 6 (ESE)',url:driveNets,checkedAt} },
  { ...air,...liquid,id:'mi355x-fse',name:'AMD MI355X · DriveNets FSE',rackCatalogId:'amd-mi355x-dlc-4x',
    scaleOutSwitchId:'drivenets-5300r',sizes:[128,256,512,1024,2048,4096,8192],
    reference:{title:'AMD–DriveNets RF-72513 · Table 12 (NCP/NCF)',url:driveNets,checkedAt} },
];

const HGX_CLUSTER_EXAMPLES = [
  ['hgx-h100-air-4x','NVIDIA HGX H100'],
  ['hgx-h200-air-4x','NVIDIA HGX H200'],
  ['hgx-b200-air-4x','NVIDIA HGX B200'],
  ['hgx-b300-air-4x','NVIDIA HGX B300'],
] as const satisfies readonly [string,string][];

export function additionalGpuExamples(): GpuExample[] {
  return HGX_CLUSTER_EXAMPLES.map(([catalogId,name])=>{
    const rack = findCatalogItem(catalogId)!;
    return { ...air, id:catalogId, name, rackCatalogId:catalogId, sizes:[64,256,1024], scaleOutSwitchId:'nvidia-sn5600',
      referenceKind:'equipment-spec',reference:{title:rack.links?.[0]?.label??'HGX system specification',url:rack.links?.[0]?.url??nvidia+'/enterprise-reference-architectures/hgx-ai-factory-h100-h200-b200/latest/network-logical-architecture.html',checkedAt} };
  });
}

export const GALAXY_TORUS_EXAMPLE: GpuExample = {
  ...air,id:'tenstorrent-galaxy-torus',name:'Tenstorrent Blackhole Galaxy Rev C · 8×16 Torus',
  accelerator:'other',gpusPerNode:32,rackCatalogId:'tenstorrent-galaxy-2x',sizes:[128],
  scaleOutSwitchId:'nvidia-sn5600',
  reference:{title:'Tenstorrent CableGen · Blackhole Rev C, four Galaxies, 8×16 2D torus',
    url:'https://github.com/tenstorrent/tt-CableGen/blob/main/defined_topologies/CablingGuides/cabling_guide_BH_REV_C_8x16_torus-2d.csv',checkedAt},
};
