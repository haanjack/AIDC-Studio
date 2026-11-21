import type { CatalogItem } from '../../model/types.ts';
import { composeRack, type NodeSpec } from '../compose.ts';
import { ACCELERATOR_FLOPS } from '../flops.ts';

/**
 * NVIDIA items missing from the curated catalog: HGX H100 / H200 / B300 8-GPU nodes (+ 4-node air racks composed
 * through the node → rack composer), Vera Rubin NVL72 (announced spec, NVIDIA product page and technical blog) and Spectrum-6
 * SN6600 / SN6800 switches. HGX B200 ×4 (`hgx-b200-air-4x`) already exists in catalog.ts.
 *
 * Per-GPU numbers are public datasheet values (dense TFLOPS); node power is the DGX datasheet maximum of the same
 * generation (public-spec); rack composition (4 nodes, 48U, air) is an estimate.
 */

const NV_LINKS = {
  h100: [{ label: 'NVIDIA H100 (product page)', url: 'https://www.nvidia.com/en-us/data-center/h100/' }, { label: 'DGX SuperPOD (RA)', url: 'https://www.nvidia.com/en-us/data-center/dgx-superpod/' }],
  h200: [{ label: 'NVIDIA H200 (product page)', url: 'https://www.nvidia.com/en-us/data-center/h200/' }],
  b300: [{ label: 'NVIDIA DGX B300', url: 'https://www.nvidia.com/en-us/data-center/dgx-b300/' }, { label: 'GB300 NVL72', url: 'https://www.nvidia.com/en-us/data-center/gb300-nvl72/' }],
  vr: [{ label: 'NVIDIA DGX Vera Rubin NVL72 Hardware Guide', url: 'https://docs.nvidia.com/dgx/dgxvr-user-guide/hardware.html' }, { label: 'NVIDIA Vera Rubin (blog)', url: 'https://developer.nvidia.com/blog/nvidia-vera-rubin-pod-seven-chips-five-rack-scale-systems-one-ai-supercomputer/' }, { label: 'NVIDIA Vera Rubin NVL72 (product page)', url: 'https://www.nvidia.com/en-us/data-center/vera-rubin-nvl72/' }],
  sx: [{ label: 'Spectrum-X Ethernet', url: 'https://www.nvidia.com/en-us/networking/spectrumx/' }],
};

const hgxNics = (soGbps: number, feGbps: number): NodeSpec['nics'] => [
  { role: 'scale-out', count: 8, portsPerNic: 1, portGbps: soGbps },
  { role: 'frontend', count: 1, portsPerNic: 2, portGbps: feGbps },
  { role: 'storage', count: 1, portsPerNic: 2, portGbps: feGbps },
  { role: 'oob', count: 1, portsPerNic: 1, portGbps: 1 },
];

export const NVIDIA_NODES: NodeSpec[] = [
  {
    id: 'hgx-h100-node', vendor: 'OEM', model: 'HGX H100 8-GPU', name: 'HGX H100 8-GPU node (8U, air)', role: 'gpu',
    description: '8 × H100 SXM5 (700 W) on HGX baseboard, 2 × x86, 8 × 400G NICs, 8U air-cooled (DGX H100 class).',
    rackUnits: 8, weightKg: 130,
    power: { nameplateKW: 10.2, typicalKW: 8.2, idleKW: 2.0, peakKW: 10.2 },
    cooling: { kind: 'air', liquidFraction: 0, airflowM3s: 0.52, liquidFlowLpm: 0, maxInletC: 30 },
    cpu: { count: 2, model: 'x86 56C' }, memoryGB: 2048,
    gpu: {
      count: 8, model: 'H100 SXM5', memoryGB: 80, memBandwidthGBps: 3350, flopsPeak: 1.979e15, wattsW: 700,
      peakTflops: { fp64: 67, tf32: 495, bf16: 989, fp8: 1979 },
      scaleUp: { kind: 'nvlink', domainSize: 8, gbpsPerGpu: 7200 }, accelerator: { vendor: 'NVIDIA', family: 'Hopper', formFactor: 'sxm' },
    },
    nics: hgxNics(400, 200),
    cost: { capexUSD: 300_000, installHours: 6, leadTimeWeeks: 12 }, source: 'public-spec', links: NV_LINKS.h100,
    notes: 'DGX H100 max system power 10.2 kW, 130 kg (datasheet). H100 SXM: 80 GB HBM3 3.35 TB/s, 900 GB/s NVLink, dense TFLOPS fp8 1979 / bf16 989 / tf32 495 / fp64 67. Price estimate.',
  },
  {
    id: 'hgx-h200-node', vendor: 'OEM', model: 'HGX H200 8-GPU', name: 'HGX H200 8-GPU node (8U, air)', role: 'gpu',
    description: '8 × H200 SXM (700 W, 141 GB HBM3e) on HGX baseboard, 2 × x86, 8 × 400G NICs, 8U air-cooled.',
    rackUnits: 8, weightKg: 130,
    power: { nameplateKW: 10.2, typicalKW: 8.2, idleKW: 2.0, peakKW: 10.2 },
    cooling: { kind: 'air', liquidFraction: 0, airflowM3s: 0.52, liquidFlowLpm: 0, maxInletC: 30 },
    cpu: { count: 2, model: 'x86 56C' }, memoryGB: 2048,
    gpu: {
      count: 8, model: 'H200 SXM', memoryGB: 141, memBandwidthGBps: 4800, flopsPeak: 1.979e15, wattsW: 700,
      peakTflops: { fp64: 67, tf32: 495, bf16: 989, fp8: 1979 },
      scaleUp: { kind: 'nvlink', domainSize: 8, gbpsPerGpu: 7200 }, accelerator: { vendor: 'NVIDIA', family: 'Hopper', formFactor: 'sxm' },
    },
    nics: hgxNics(400, 200),
    cost: { capexUSD: 330_000, installHours: 6, leadTimeWeeks: 12 }, source: 'public-spec', links: NV_LINKS.h200,
    notes: 'Same compute as H100; 141 GB HBM3e at 4.8 TB/s (public spec). Node power as DGX H200 (10.2 kW). Price estimate.',
  },
  {
    id: 'hgx-b300-node', vendor: 'OEM', model: 'HGX B300 8-GPU', name: 'HGX B300 8-GPU node (10U, air)', role: 'gpu',
    description: '8 × Blackwell Ultra B300 (288 GB HBM3e) on HGX baseboard, 2 × x86, 8 × 800G (CX-8) NICs, 10U air-cooled (DGX B300 class).',
    rackUnits: 10, weightKg: 145,
    power: { nameplateKW: 14.3, typicalKW: 11.5, idleKW: 2.8, peakKW: 15.5 },
    cooling: { kind: 'air', liquidFraction: 0, airflowM3s: 0.72, liquidFlowLpm: 0, maxInletC: 30 },
    cpu: { count: 2, model: 'x86 64C' }, memoryGB: 4096,
    gpu: {
      count: 8, model: 'B300 (Blackwell Ultra)', memoryGB: 288, memBandwidthGBps: 8000, flopsPeak: 2.3e15, wattsW: 1400,
      peakTflops: { fp64: 1.2, tf32: 1100, ...ACCELERATOR_FLOPS.b300.peakTflops },
      scaleUp: { kind: 'nvlink', domainSize: 8, gbpsPerGpu: 14400 }, accelerator: { vendor: 'NVIDIA', family: 'Blackwell Ultra', formFactor: 'sxm' },
    },
    nics: hgxNics(800, 400),
    cost: { capexUSD: 520_000, installHours: 8, leadTimeWeeks: 20 }, source: 'public-spec', links: NV_LINKS.b300,
    notes: 'DGX B300 max 14.3 kW (datasheet). B300: 288 GB HBM3e 8 TB/s; bf16/fp8/fp4 = catalog/flops.ts B300 family (DGX B300 page: FP4 144 | 108 PFLOPS sparse | dense → 13.5 PF/GPU dense, vendor-claim; FP8 72 PF sparse → 4.5 PF dense, derived; BF16 2.25 PF estimate). tf32/fp64 estimates. gpuFlopsPeak 2.3e15 follows the GB300 convention of catalog.ts. Price estimate.',
  },
];

/** Generic HGX chassis classes, not OEM product catalog entries. Heights verified against public system examples. */
const b200Air:NodeSpec={...structuredClone(NVIDIA_NODES[2]),id:'hgx-b200-air-node',model:'HGX B200 8-GPU',name:'B200 8-GPU node (10U, air)',description:'Generic 10U air-cooled HGX B200 class; system quantities and cost are planning estimates.',rackUnits:10,
 gpu:{...structuredClone(NVIDIA_NODES[2].gpu!),model:'B200',memoryGB:180,wattsW:1000,flopsPeak:2e15,peakTflops:{...ACCELERATOR_FLOPS.b200.peakTflops},scaleUp:{kind:'nvlink',domainSize:8,gbpsPerGpu:14400},accelerator:{vendor:'NVIDIA',family:'Blackwell',formFactor:'sxm'}},
 nics:hgxNics(400,200),source:'estimate',links:[{label:'Public B200 10U air-cooled chassis example',url:'https://www.supermicro.com/datasheet/datasheet_SuperCluster_B200_10U_Air_Cooled.pdf'}],notes:'10U air chassis and eight 180GB GPUs follow public HGX examples. Node power 14.3kW, host memory, weight, cost and fan/flow parameters are planning estimates; not an OEM SKU.'};
const liquidNode=(base:NodeSpec,id:string):NodeSpec=>({...structuredClone(base),id,name:`${base.gpu!.model} 8-GPU node (4U, DLC)`,description:'Generic 4U direct-liquid-cooled HGX chassis class.',rackUnits:4,source:'estimate',cooling:{kind:'dlc',liquidFraction:.9,airflowM3s:.12,liquidFlowLpm:20,maxInletC:35,maxCoolantSupplyC:40},links:[{label:'Public 4U liquid-cooled HGX chassis classes',url:'https://www.supermicro.com/en/products/gpu/liquid-cooled'}],notes:'4U/eight-GPU chassis class is supported by public systems. System power is retained from the generic air envelope; liquid capture 90%, 20 LPM and all system-level quantities are estimates. Not an OEM SKU or an NVL72 rack-scale system.'});
NVIDIA_NODES.push(b200Air,liquidNode(b200Air,'hgx-b200-dlc-node'),liquidNode(NVIDIA_NODES[2],'hgx-b300-dlc-node'));

const dgxB300: NodeSpec = {
  ...structuredClone(NVIDIA_NODES[2]),
  id: 'nvidia-dgx-b300-node',
  vendor: 'NVIDIA',
  model: 'DGX B300',
  name: 'DGX B300 server (8 GPU, 10U, AC)',
  description: 'Eight B300 GPUs in a 10U air-cooled server with two Intel Xeon 6776P CPUs and eight 800 Gb/s ConnectX-8 adapters.',
  chassisDims: { w: .4826, d: .9042, h: .442 },
  meta: { frontBezel: 'dgx-b300' },
  weightKg: 168,
  power: { nameplateKW: 15, typicalKW: 11.5, idleKW: 2.8, peakKW: 15, feeds: 2, voltageV: 230 },
  cooling: { kind: 'air', liquidFraction: 0, airflowM3s: 1500 * 0.00047194745, liquidFlowLpm: 0, maxInletC: 35 },
  cpu: { count: 2, model: 'Intel Xeon 6776P' },
  memoryGB: 2048,
  nics: [
    ...hgxNics(800, 400).filter((nic) => nic.role !== 'oob'),
    { role: 'oob', count: 2, portsPerNic: 1, portGbps: 1 },
  ],
  links: [
    { label: 'NVIDIA DGX B300 hardware and power specifications', url: 'https://docs.nvidia.com/dgx/dgxb300-user-guide/introduction-to-dgxb300.html' },
    { label: 'NVIDIA DGX B300 rack cooling and rear-door exchanger design', url: 'https://docs.nvidia.com/dgx-pdf/data-center-best-practices-with-dgx-b300-v1.pdf' },
    { label: 'NVIDIA DGX B300 AC SuperPOD reference architecture', url: 'https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300-xdr/latest/dgx-superpod-architecture.html' },
  ],
  notes: 'NVIDIA DGX B300 User Guide, checked 2026-11-11: eight GPUs, 10RU, 168 kg AC system, two Xeon 6776P CPUs, 2TB default host RAM, 1500 CFM at 70% PWM, 35C maximum inlet; power specifications list a 15kW system maximum. GPU and performance fields use the shared B300 family table. Typical/idle power, price, installation time and lead time are planning estimates. Physical chassis 482.6 x 904.2 x 442 mm. The example uses the AC/PDU version.',
};
NVIDIA_NODES.push(dgxB300);
const DGX_B300_RACKS = [1, 4].map((nodesPerRack) => {
  const rack = composeRack({
    node: dgxB300, nodesPerRack, rackModel: 'rack-48u-600x1200',
    id: `nvidia-dgx-b300-${nodesPerRack}x`,
    name: `DGX B300 server rack (${nodesPerRack} × 8 GPU, AC)`,
    ...(nodesPerRack === 4 ? { pdu: { count: 3, rackUnits: 2 }, positions: { 'pdu-1': 1 } } : {}),
    source: 'estimate',
  });
  rack.links = dgxB300.links;
  rack.notes += ' The AC SuperPOD diagram shows four servers and three 2U PDUs per rack. The PDU position is a planning assumption and the exact PDU rating depends on the ordered unit. The one-server rack is a standalone-server study.';
  return rack;
});

const dgxH100:NodeSpec={
  ...structuredClone(NVIDIA_NODES[0]),id:'nvidia-dgx-h100-node',vendor:'NVIDIA',model:'DGX H100',name:'DGX H100 server (8 GPU, 8U)',
  description:'8 H100 GPUs, eight NDR400 compute links, air cooling.',weightKg:130.45,cpu:{count:2,model:'Intel Xeon 8480C'},
  links:[{label:'DGX H100 hardware',url:'https://docs.nvidia.com/dgx/dgxh100-user-guide/introduction-to-dgxh100.html'}],
  notes:'8U, 130.45 kg maximum, 10.2 kW maximum; modeled workload power and rack components are planning values.',
};
const dgxH200:NodeSpec={
  ...structuredClone(dgxH100),id:'nvidia-dgx-h200-node',model:'DGX H200',name:'DGX H200 server (8 GPU, 8U)',
  description:'8 H200 GPUs, eight NDR400 compute links, air cooling.',gpu:structuredClone(NVIDIA_NODES[1].gpu),
};
const dgxB200:NodeSpec={
  ...structuredClone(b200Air),id:'nvidia-dgx-b200-node',vendor:'NVIDIA',model:'DGX B200',name:'DGX B200 server (8 GPU, 10U)',
  description:'8 B200 GPUs, eight NDR400 compute links, air cooling.',nics:hgxNics(400,400),
  links:[{label:'DGX B200 hardware',url:'https://docs.nvidia.com/dgx/dgxb200-user-guide/index.html'}],
  notes:'10U, eight B200 GPUs and 14.3 kW maximum system budget. Typical and idle power, airflow and weight are planning values.',
};
const dgxB300Dc:NodeSpec={
  ...structuredClone(dgxB300),id:'nvidia-dgx-b300-dc-node',model:'DGX B300 DC',name:'DGX B300 DC busbar server (8 GPU)',
  description:'Air-cooled MGX DC busbar server with dual-plane 400GbE. High-density racks can use an active rear-door heat exchanger.',
  weightKg:123,
  cooling:{...dgxB300.cooling,airflowM3s:1350*0.00047194745},
  nics:[...hgxNics(400,400).filter(n=>n.role!=='scale-out'),{role:'scale-out',count:8,portsPerNic:2,portGbps:400}],
  source:'estimate',
  links:[{label:'DGX B300 Spectrum-X/DC architecture',url:'https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300/latest/network-fabrics.html'},...dgxB300.links!],
  notes:'Two 400GbE connections per GPU, four servers and four 1U 33 kW shelves follow the DC reference. The servers are air cooled, with a published 1350 CFM at 70% PWM. The cooling model represents the server airflow. A rear-door heat exchanger is a rack-level option.',
};
const NVIDIA_DGX_CLUSTER_RACKS=[dgxH100,dgxH200,dgxB200,dgxB300Dc].map(node=>{
  const nodesPerRack=node===dgxB200?2:4;
  const rack=composeRack({node,nodesPerRack,rackModel:'rack-48u-600x1200',id:node.id.replace('-node','-'+nodesPerRack+'x'),name:node.model+` rack (${nodesPerRack} servers)`,source:'estimate',
    ...(node===dgxB300Dc ? {powerShelves:{count:4,ratingKW:33,rackUnits:1},positions:{'ps-1':1,'ps-2':2,'ps-3':3,'ps-4':4}} : {})});
  rack.links=node.links;
  rack.meta={...rack.meta,templateSlots:[node===dgxB300Dc?'custom:primary':'std-eia-air-du:primary']};
  if(node===dgxB300Dc)rack.compute!.railsPerNode=16;
  return rack;
});
NVIDIA_NODES.push(dgxH100,dgxH200,dgxB200,dgxB300Dc);

const hgxRack = (node: NodeSpec, id: string, name: string, color: string): CatalogItem => {
  const r = composeRack({ node, nodesPerRack: 4, rackModel: 'rack-48u-600x1200', id, name, color, source: 'estimate' });
  r.notes = `${r.notes} Rack composition (4 nodes, 48U, air) is an estimate consistent with hgx-b200-air-4x; per-GPU values are public specs.`;
  r.links = node.links;
  return r;
};

const NVIDIA_RACKS: CatalogItem[] = [
  hgxRack(NVIDIA_NODES[0], 'hgx-h100-air-4x', 'HGX H100 Air-cooled Rack (4×8 GPU)', '#2b2f33'),
  hgxRack(NVIDIA_NODES[1], 'hgx-h200-air-4x', 'HGX H200 Air-cooled Rack (4×8 GPU)', '#2b2f33'),
  hgxRack(NVIDIA_NODES[2], 'hgx-b300-air-4x', 'HGX B300 Air-cooled Rack (4×8 GPU)', '#2b2f33'),
  {
    id: 'nvidia-vr-nvl72',
    category: 'gpu-rack',
    vendor: 'NVIDIA',
    model: 'Vera Rubin NVL72',
    name: 'Vera Rubin NVL72 (announced)',
    rackComposition: { managementSwitches: 2, powerShelf: { perBank: 2, units: 3, kw: 110 } },
    description: 'NVIDIA Vera Rubin NVL72 — 18 compute trays (72 Rubin GPUs, 36 Vera CPUs), 9 NVLink switch trays, 100% liquid-cooled MGX rack with power shelves and bus bar. Announced specification (NVIDIA product page).',
    dims: { w: 0.6, d: 1.2, h: 2.3 },
    weightKg: 1800,
    clearance: { front: 1.2, rear: 0.9, sides: 0 },
    power: { nameplateKW: 227, typicalKW: 190, idleKW: 60, peakKW: 260, rampUpKWps: 25, rampDownKWps: 25, feeds: 2, voltageV: 415 },
    cooling: { liquidFraction: 0.97, airflowM3s: 0.4, liquidFlowLpm: 160, maxInletC: 35, maxCoolantSupplyC: 45 },
    compute: {
      gpus: 72, gpuModel: 'Rubin', cpus: 36, cpuModel: 'Vera',
      scaleOutPortsPerGpu: 1, scaleOutPortGbps: 1600, frontendPorts: 18, frontendPortGbps: 800,
      storagePorts: 0, storagePortGbps: 800, oobPorts: 32,
      gpuMemoryGB: 288, gpuFlopsPeak: 8.3e15,
      memBandwidthGBps: 19444, railsPerNode: 4, nodesPerRack: 18, gpusPerNode: 4,
      // dense per-GPU basis (catalog/flops.ts): 3,600 PFLOPS NVFP4 / 1,260 PFLOPS FP8 rack headlines are sparse → ÷ 72 ÷ 2
      peakTflops: { ...ACCELERATOR_FLOPS.rubin.peakTflops },
      scaleUp: { kind: 'nvlink', domainSize: 72, gbpsPerGpu: 28900 },
      accelerator: { vendor: 'NVIDIA', family: 'Rubin', formFactor: 'custom' },
    },
    cost: { capexUSD: 6_500_000, installHours: 70, leadTimeWeeks: 36 },
    asset: { glb: 'generic_rack_eia48_dlc.glb', usd: 'usd/Generic/generic_rack_eia48_dlc.usd', color: '#2f3438' },
    source: 'announced',
    links: NV_LINKS.vr,
    notes: 'announced (NVIDIA Vera Rubin NVL72 product page, retrieved 2026-09-15): 72 Rubin GPUs / 36 Vera CPUs, 20.7 TB HBM4 (288 GB/GPU), 1,400 TB/s memory bandwidth (19.4 TB/s = memBandwidthGBps 19444 per GPU), NVFP4 inference 3,600 PFLOPS and FP8/FP6 training 1,260 PFLOPS per rack, inlet 45 °C; NVLink 6 scale-up 260 TB/s per rack (NVIDIA technical blog 2026-03-16; the product page lists 216 TB/s — scaleUp.gbpsPerGpu 28900 keeps the blog figure); ConnectX-9 SuperNIC 1.6 Tb/s class scale-out (announced). estimate (not published): rack power 227 kW nameplate / 260 kW peak and ramp, liquid fraction, flow, dimensions, weight, price.',
  },
  {
    id: 'nvidia-groq3-lpx',
    category: 'gpu-rack',
    vendor: 'NVIDIA',
    model: 'Groq 3 LPX',
    name: 'NVIDIA Groq 3 LPX (256 × LP30)',
    description: 'NVIDIA Groq 3 LPX rack for latency-sensitive inference alongside Vera Rubin NVL72, with 16 liquid-cooled 2U compute trays.',
    dims: { w: 0.6, d: 1.2, h: 2.3 }, // estimate (assumed MGX-class frame like NVL72; not stated)
    weightKg: 1500, // estimate
    clearance: { front: 1.2, rear: 0.9, sides: 0 },
    power: { nameplateKW: 130, typicalKW: 110, idleKW: 35, peakKW: 140, rampUpKWps: 10, rampDownKWps: 10, feeds: 2, voltageV: 415 }, // estimate (not stated)
    cooling: { liquidFraction: 0.9, airflowM3s: 0.8, liquidFlowLpm: 100, maxInletC: 35, maxCoolantSupplyC: 45 }, // estimate (not stated)
    compute: {
      gpus: 256,
      gpuModel: 'Groq LP30 (LPU)', cpus: 16, cpuModel: 'LPX tray host processor',
      scaleOutPortsPerGpu: 0, scaleOutPortGbps: 0, frontendPorts: 32, frontendPortGbps: 400, storagePorts: 0, storagePortGbps: 0, oobPorts: 34, // estimate
      // Per-chip averages from the 16-chip tray specification. FP8 peak density is unspecified.
      gpuMemoryGB: .5, gpuFlopsPeak: 1.2e15, memBandwidthGBps: 150000, railsPerNode: 0, peakTflops: { fp8: 1200 },
      nodesPerRack: 16, gpusPerNode: 16,
      scaleUp: { kind: 'vendor-proprietary', family: 'Groq LPU C2C', domainSize: 256, gbpsPerGpu: 0 },
      accelerator: { vendor: 'NVIDIA', family: 'Groq 3 LPU (LP30)', formFactor: 'custom' },
    },
    cost: { capexUSD: 3_000_000, installHours: 40, leadTimeWeeks: 26 }, // estimate
    asset: { color: '#3a2f22' },
    source: 'estimate',
    meta: { rackClass: 'lpu-accelerator', specStatus: 'announced', announcedFields: ['16 × 2U compute trays', '256 × LP30', '128 GB total SRAM'] },
    formFactor: { rack: 'orv3-mgx', unitPitchMm: 44.45, heightUnits: 48, usableUnits: 48, nodeHeightUnits: 2 },
    rackUnits: 48,
    links: [
      { label: 'NVIDIA technical blog: Groq 3 LPX rack and tray specifications', url: 'https://developer.nvidia.com/blog/inside-nvidia-groq-3-lpx-the-low-latency-inference-accelerator-for-the-nvidia-vera-rubin-platform/' },
      { label: 'NVIDIA blog: Vera Rubin inference with Groq 3 LPX (2026-08-24)', url: 'https://blogs.nvidia.com/blog/vera-rubin-lpx-spectrum-x-nvlink-fusion/' },
      { label: 'NVIDIA news: Groq 3 LPX in full production (2026-08-24)', url: 'https://nvidianews.nvidia.com/news/nvidia-groq-3-lpx-now-in-full-production-with-world-class-speed-for-agentic-ai' },
      { label: 'NVIDIA Vera Rubin NVL72', url: 'https://www.nvidia.com/en-us/data-center/vera-rubin-nvl72/' },
    ],
    notes: 'NVIDIA publishes 16 liquid-cooled 2U trays with 16 LP30s, 8 GB SRAM, 2.4 PB/s SRAM bandwidth and 19.2 PFLOPS FP8 per tray. The rack envelope, slot positions, external ports, power, heat split, coolant flow, and cost use planning values. Rated C2C bandwidth is reported in the linked rack specification, separate from the external fabric model.',
  },
];

const NVIDIA_SWITCHES: CatalogItem[] = [
  {
    id: 'nvidia-sn6600', category: 'switch', vendor: 'NVIDIA', model: 'Spectrum-6 SN6600', name: 'Spectrum-6 SN6600 (800GbE ×128, liquid)',
    description: 'Spectrum-6 Ethernet switch for Spectrum-X, 102.4 Tb/s, 128 × 800GbE, liquid-cooled (announced; SN6810 = CPO variant).',
    dims: { w: 0.44, d: 0.8, h: 0.178 }, weightKg: 50, clearance: { front: 0, rear: 0, sides: 0 },
    power: { nameplateKW: 5.0, typicalKW: 3.8, idleKW: 1.6, peakKW: 5.2, feeds: 2, voltageV: 230 },
    cooling: { liquidFraction: 0.8, airflowM3s: 0.1, liquidFlowLpm: 6, maxInletC: 35, maxCoolantSupplyC: 40 },
    switch: { fabric: 'spectrumx-800', ports: 128, portGbps: 800, rackUnits: 4, role: 'any' },
    cost: { capexUSD: 160_000, installHours: 6, leadTimeWeeks: 24 }, source: 'announced', links: NV_LINKS.sx,
    notes: 'Announced (NVIDIA Vera Rubin POD technical blog, 2026-03-16, retrieved 2026-09-15): 102.4 Tb/s Spectrum-6 switch with 512 lanes of 200 Gb/s (= 128 × 800G). Liquid cooling, power, RU, weight, flow and price are estimates (102.4T-class ASIC + optics).',
  },
  {
    id: 'nvidia-sn6800', category: 'switch', vendor: 'NVIDIA', model: 'Spectrum-6 SN6800', name: 'Spectrum-6 SN6800 (800GbE ×512, chassis, liquid)',
    description: 'Spectrum-6 chassis switch, 409.6 Tb/s, 512 × 800GbE, liquid-cooled (announced).',
    dims: { w: 0.44, d: 0.9, h: 0.71 }, weightKg: 220, clearance: { front: 0, rear: 0, sides: 0 },
    power: { nameplateKW: 20, typicalKW: 15, idleKW: 6, peakKW: 21, feeds: 2, voltageV: 230 },
    cooling: { liquidFraction: 0.8, airflowM3s: 0.4, liquidFlowLpm: 24, maxInletC: 35, maxCoolantSupplyC: 40 },
    switch: { fabric: 'spectrumx-800', ports: 512, portGbps: 800, rackUnits: 16, role: 'spine' },
    cost: { capexUSD: 700_000, installHours: 16, leadTimeWeeks: 28 }, source: 'announced', links: NV_LINKS.sx,
    notes: 'Spectrum-6 chassis class, 409.6 Tb/s / 512 × 800G (NVIDIA announcement; not re-verified on a public spec page 2026-09-15). Liquid cooling, 16 RU, 20 kW and price are estimates.',
  },
];

const DENSE_HGX_RACKS:CatalogItem[] = [
  ...['hgx-b200-dlc-node','hgx-b300-dlc-node'].map(nodeId=>{
    const node=NVIDIA_NODES.find(n=>n.id===nodeId)!;
    const r=composeRack({node,nodesPerRack:8,rackModel:'rack-48u-600x1200',id:nodeId.replace('-node','-8x'),name:`${node.gpu!.model} DLC Rack (8×8 GPU, 4U nodes)`,source:'estimate'});
    r.notes+=' Eight-node density preset: 32U of servers in a 48U frame, external CDU assumed; validate switch/manifold reserves, power and residual air cooling. Public 4U B300 deployments include 64 GPU/rack. Not a universal density limit.';return r;
  }),
];
const rubin=NVIDIA_RACKS.find(r=>r.id==='nvidia-vr-nvl72')!;
const rubinSuperpod:CatalogItem={
  ...structuredClone(rubin),id:'nvidia-vr-nvl72-dual-800',name:'DGX Vera Rubin NVL72 (dual 800G)',
  compute:{...rubin.compute!,scaleOutPortsPerGpu:2,scaleOutPortGbps:800,railsPerNode:8,frontendPortGbps:400},
  meta:{...rubin.meta,templateSlots:['rack-scale-liquid-du:primary']},
  links:[{label:'Vera Rubin NVL72 hardware',url:'https://docs.nvidia.com/dgx/dgxvr-user-guide/hardware.html'},...rubin.links!],
  notes:'Two separate 800G ports per GPU for dual-plane SuperPOD variants. Rack power, flow and chassis dimensions use the planning envelope of the existing Rubin seed.',
};
const rubinNvl8:NodeSpec={
  ...structuredClone(dgxB300),id:'nvidia-rubin-nvl8-node',model:'DGX Rubin NVL8 PS',name:'DGX Rubin NVL8 PS (8 GPU, DLC)',
  chassisDims:undefined,meta:undefined,
  description:'Eight-Rubin-GPU system with 800G XDR compute links. Rack density and power are based on the SuperPOD planning example.',
  rackUnits:5,power:{nameplateKW:225/8,typicalKW:190/8,idleKW:60/8,peakKW:225/8},gpu:{...dgxB300.gpu!,model:'Rubin',memoryGB:288,memBandwidthGBps:19444,flopsPeak:8.3e15,wattsW:1800,peakTflops:{...ACCELERATOR_FLOPS.rubin.peakTflops},scaleUp:{kind:'nvlink',domainSize:8,gbpsPerGpu:28800},accelerator:{vendor:'NVIDIA',family:'Rubin',formFactor:'custom'}},
  cooling:{kind:'dlc',liquidFraction:.95,airflowM3s:.08,liquidFlowLpm:25,maxInletC:35,maxCoolantSupplyC:45},
  source:'estimate',links:[{label:'DGX Rubin NVL8 PS SuperPOD architecture',url:'https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-rubinx86/latest/dgx-superpod-architecture.html'}],
  notes:'The reference puts eight systems in a roughly 225 kW rack. Chassis height (5U), weight, host configuration, heat split and flow are planning estimates.',
};
NVIDIA_NODES.push(rubinNvl8);
const rubinNvl8Rack=composeRack({node:rubinNvl8,nodesPerRack:8,rackModel:'rack-48u-600x1200',id:'nvidia-rubin-nvl8-8x',name:'DGX Rubin NVL8 PS rack (8 servers)',source:'estimate'});
rubinNvl8Rack.links=rubinNvl8.links;
rubinNvl8Rack.meta={...rubinNvl8Rack.meta,templateSlots:['custom:primary']};
export const NVIDIA_EXTRA_CATALOG: CatalogItem[] = [...NVIDIA_RACKS, ...DENSE_HGX_RACKS, ...DGX_B300_RACKS, ...NVIDIA_DGX_CLUSTER_RACKS, rubinSuperpod, rubinNvl8Rack, ...NVIDIA_SWITCHES];
