import { composeRack, type NodeSpec, type RackModel } from '../compose.ts';
import type { CatalogItem } from '../../model/types.ts';
import { AMD_NODES } from './amd.ts';
import { NVIDIA_EXTRA_CATALOG, NVIDIA_NODES } from './nvidia-extra.ts';
import { NO_STANDARD, std } from './std-helpers.ts';

const mi355x = AMD_NODES.find(node => node.id === 'amd-mi355x-dlc-node')!;
const b200 = NVIDIA_NODES.find(node => node.id === 'hgx-b200-dlc-node')!;
const b300 = NVIDIA_NODES.find(node => node.id === 'hgx-b300-dlc-node')!;
const epyc = { count: 2, model: 'AMD EPYC 9005' };

const dellFrameLink = {
  label: 'Dell IR7044 rack frame dimensions and weight',
  url: 'https://www.dell.com/support/manuals/en-ba/dell-powershelf-33-1r6019-delta/pe_ir7000_ism_pub/rack-frame-dimensions-and-weight?guid=guid-bfd3068f-d492-4c76-8841-d14df24b3f83&lang=en-us',
};
const dellShelfLinks = [
  { label: 'Dell IR7000 supported 33 kW power shelf', url: 'https://www.dell.com/support/manuals/en-us/dell-integrated-rack-7044/pe_ir7000_ism_pub/poweredge-ir7000-configurations-and-features?guid=guid-7ca03db2-a114-4539-97d7-2d6d69e400ff' },
  { label: 'Dell IR7000 power shelf dimensions', url: 'https://www.dell.com/support/manuals/en-in/dell-powershelf-33-1r6019-delta/pe_ir7000_ism_pub/power-shelf-dimensions?guid=guid-950d73c1-05c7-4c1f-baa7-dcea6767f7b6&lang=en-us' },
  { label: 'Dell IR7000 loaded power shelf weight', url: 'https://www.dell.com/support/manuals/en-ba/dell-powershelf-33-1r6019-delta/pe_ir7000_ism_pub/power-shelf-weight-specifications?guid=guid-c0857097-2472-4471-928f-62d080d276f8&lang=en-us' },
];
const dellPowerShelves = { count: 6, ratingKW: 33, rackUnits: 1, weightKg: 38 };
const dellShelfPositions = Object.fromEntries(Array.from({ length: dellPowerShelves.count }, (_, i) => ['ps-' + (i + 1), i + 1]));
const dellFrame: RackModel = {
  id: 'dell-ir7044', vendor: 'Dell', model: 'IR7044', name: 'Dell IR7044 rack (44 OU)',
  dims: { w: .75, d: 1.345, h: 2.29 }, weightKg: 277, rackUnits: 44,
  clearance: { front: 1.2, rear: .9, sides: 0 }, form: 'orv3-21', source: 'vendor-datasheet',
  formFactor: { rack: 'orv3', unitPitchMm: 48, heightUnits: 44, usableUnits: 44 },
  standards: [std(NO_STANDARD, 'proprietary', 'rack', 'verified', {
    note: 'Dell IR7044 frame and rack integration.',
    evidence: { ...dellFrameLink, kind: 'vendor-datasheet', accessed: '2026-11-20' },
  })],
  cost: { capexUSD: 4500, installHours: 6, leadTimeWeeks: 6 },
  notes: 'Depth includes both doors. Frame weight excludes busbar, manifold and other fittings.',
};

const dell = {
  vendor: 'Dell', model: 'PowerEdge XE9785L', shortModel: 'XE9785L', rackUnits: 3, weightKg: 95.4, cpu: epyc,
  chassisDims: { w: .537, d: 1.04795, h: .1405 },
  links: [
    { label: 'Dell XE9785L sled dimensions (with fan)', url: 'https://www.dell.com/support/manuals/en-us/poweredge-xe9785l/pexe9785l_ism_pub/Chassis-dimensions?guid=guid-22a1f6f1-f842-4a66-b3cf-f14f51e4020e&lang=en-us' },
    { label: 'Dell XE9785L system weight and supported GPU variants', url: 'https://www.dell.com/support/manuals/en-pk/poweredge-xe9785l/pexe9785l_ism_pub/system-weight?guid=guid-d9185761-d5b3-4e2e-9c75-8cca024fa9a9&lang=en-us' },
    { label: 'Dell XE9785L MI355X deployment in IR7000', url: 'https://www.dell.com/en-us/infohub/articles/inference-with-llama-4-on-dell-poweredge-xe-servers-comparing-amd-mi300x-and-mi355x' },
  ],
};
const hpe = {
  vendor: 'HPE', model: 'ProLiant Compute XD685', shortModel: 'XD685', rackUnits: 5, weightKg: 103, cpu: epyc,
  chassisDims: { w: .448, d: 1.049, h: .2177 },
  links: [{ label: 'HPE ProLiant Compute XD685 QuickSpecs', url: 'https://www.hpe.com/us/en/collaterals/collateral.a00073553enw.html' }],
};
const supermicro = {
  vendor: 'Supermicro', model: 'AS-4126GS-NMR-LCC', shortModel: 'AS-4126GS-NMR-LCC', rackUnits: 4, cpu: epyc,
  chassisDims: { w: .449, d: .89535, h: .174 },
  links: [{ label: 'Supermicro AS-4126GS-NMR-LCC chassis and GPU specifications', url: 'https://www.supermicro.com/en/products/system/gpu/4u/as-4126gs-nmr-lcc' }],
};

function server(base: NodeSpec, id: string, { shortModel, ...spec }: Pick<NodeSpec, 'vendor' | 'model' | 'rackUnits' | 'chassisDims' | 'cpu' | 'links'> & { weightKg?: number; shortModel: string }): NodeSpec {
  return {
    ...structuredClone(base), ...spec, id,
    name: `${shortModel} · ${base.gpu!.model}`,
    description: `${spec.rackUnits}${spec.vendor === 'Dell' ? 'OU' : 'U'} direct-liquid-cooled chassis with eight ${base.gpu!.model} GPUs.`,
    source: 'estimate',
    notes: 'Server dimensions and supported GPU follow the manufacturer. Power draw, cooling capture and flow, host memory, NIC configuration and cost use planning estimates.' + (spec.weightKg === undefined ? ' Loaded chassis weight is estimated.' : ''),
  };
}

export const OEM_SERVER_NODES = [
  server(mi355x, 'dell-xe9785l-mi355x', dell),
  server(b300, 'dell-xe9785l-b300', dell),
  server(mi355x, 'hpe-xd685-mi355x', hpe),
  server(b200, 'hpe-xd685-b200', hpe),
  server(b300, 'hpe-xd685-b300', hpe),
  server(mi355x, 'supermicro-as4126gs-mi355x', supermicro),
];

const rubin = NVIDIA_EXTRA_CATALOG.find(item => item.id === 'nvidia-vr-nvl72')!;
const lenovoGuide = { label: 'Lenovo NVIDIA Vera Rubin NVL72 Product Guide', url: 'https://lenovopress.lenovo.com/lp2527-lenovo-nvidia-vera-rubin-nvl72' };
const lenovoRubin: CatalogItem = {
  ...structuredClone(rubin),
  id: 'lenovo-vr-nvl72', vendor: 'Lenovo', model: 'NVIDIA Vera Rubin NVL72', name: 'Lenovo Vera Rubin NVL72', rackUnits: 48,
  description: 'Integrated MGX rack with 18 GPU trays, nine NVLink trays, four power shelves and two management switches.',
  dims: { w: .6, d: 1.068, h: 2.294 },
  formFactor: { rack: 'orv3-mgx', unitPitchMm: 44.45, heightUnits: 48, usableUnits: 48 },
  standards: [std(NO_STANDARD, 'proprietary', 'rack', 'verified', {
    note: 'NVIDIA MGX rack-scale platform integrated by Lenovo.',
    evidence: { ...lenovoGuide, kind: 'vendor-datasheet', accessed: '2026-11-20' },
  })],
  cooling: { ...rubin.cooling!, liquidFraction: .96 },
  source: 'estimate',
  asset: { color: '#33383e' },
  links: [lenovoGuide],
  notes: 'Uses the published 48U frame without the depth extension, 227 kW maximum operating TDP and 96% nominal liquid heat capture. Flow, installed rack weight, electrical envelope, and cost are planning estimates.',
  meta: { oemPlanningRack: true, templateSlots: ['rack-scale-liquid-du:primary'] },
};

export const OEM_SERVER_RACKS: CatalogItem[] = [
  ...OEM_SERVER_NODES.map(node => {
    const isDell = node.vendor === 'Dell';
    const item = composeRack({
      node, nodesPerRack: 8, rackModel: isDell ? dellFrame : 'rack-eia310-48u', id: `${node.id}-8x`,
      name: `${node.vendor} ${node.model} · ${node.gpu!.model} · 8 servers`,
      ...(isDell ? { powerShelves: dellPowerShelves, positions: dellShelfPositions } : {}),
    });
    return {
      ...item,
      links: [...(node.links ?? []), ...(isDell ? [dellFrameLink, ...dellShelfLinks] : [])],
      notes: `Eight servers per rack is an AIDC Studio planning assumption. ${isDell ? 'IR7044 footprint includes both doors. Six Dell 33 kW shelves at the base are a planning population. Confirm feed redundancy and busbar limits for the ordered rack. ' : ''}${item.notes}`,
      meta: { ...item.meta, oemPlanningRack: true, templateSlots: ['custom:primary'] },
    };
  }),
  lenovoRubin,
];
