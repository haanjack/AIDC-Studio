import type { NetworkSwitchSpec } from '../model/types.ts';
import { leavesForPorts } from './radix.ts';

// ───────────── DDC (DriveNets FSE) ─────────────

/** AMD–DriveNets System RA Table 11 (validated 2-tier FSE base clusters). endpoints = 800G endpoints. */
export const DDC_TABLE: { name: string; endpoints800: number; ncf: number; ncp: number }[] = [
  { name: 'AI-108-800', endpoints800: 108, ncf: 1, ncp: 6 },
  { name: 'AI-216-800', endpoints800: 216, ncf: 2, ncp: 12 },
  { name: 'AI-576-800', endpoints800: 576, ncf: 5, ncp: 32 },
  { name: 'AI-1152-800', endpoints800: 1152, ncf: 10, ncp: 64 },
  { name: 'AI-2304-800', endpoints800: 2304, ncf: 20, ncp: 128 },
  { name: 'AI-4608-800', endpoints800: 4608, ncf: 40, ncp: 256 },
];
const NCP_NET_PORTS = 18;
const NCP_FABRIC_PORTS = 20;
export const NCF_PORTS = 128;
/** 800G network ports an NCP populates with 400G endpoints in the TOR-aligned Table 12 designs (32 × 400G = 16 of 18; RA Fig 20 "32/36") */
const NCP_NET_PORTS_TOR_400 = 16;
/** 2-tier FSE cap: one 400G lane per NCP–NCF pair → NCP ≤ 2 × NCF ports (256), NCF ≤ 2 × NCP fabric ports (40) */
export const DDC_MAX_NCP = 2 * NCF_PORTS;
export const DDC_MAX_NCF = 2 * NCP_FABRIC_PORTS;

export interface DdcSizing {
  ncp: number;
  ncf: number;
  /** RA base cluster the NCF count was read from (absent beyond AI-4608-800) */
  base?: string;
  /** false beyond the largest validated base cluster — the NCF count is an extrapolation */
  withinRA: boolean;
  /** false when the 2-tier FSE cap (256 NCP / 40 NCF) is exceeded — a 3-tier FSE is not sized in the RA */
  feasible: boolean;
}

export interface DdcOptions {
  /** endpoint (NIC) speed; 400G endpoints follow Table 12 (32 × 400G per NCP), 800G endpoints Table 11 (18 × 800G per NCP) */
  endpointGbps?: number;
  /** rail-optimized full population: 36 × 400G per NCP (only the RA's 9,216-endpoint row; default false = TOR-aligned) */
  railOptimized?: boolean;
}

/**
 * DDC sizing (review-pdf-amd-drivenets.md corrections #2/#3, QA-network-v2 #1/#2): pick the base cluster whose endpoint count
 * covers the design and keep its NCF count; NCPs = ceil(endpoints800 / 18) for 800G endpoints (Table 11) and ceil(endpoints400 / 32)
 * for 400G endpoints (Table 12, TOR-aligned; 36 per NCP only for rail-optimized full population). Table 12 designs never use
 * AI-108-800 — the minimum base for 400G endpoints is AI-216-800 (2 NCF). Beyond AI-4608-800 the 2-tier FSE (20 fabric ports per
 * NCP, 1 × 400G lane per NCP–NCF pair) is extrapolated as NCF = ceil(NCP·20/128) with `withinRA: false`, and `feasible` turns false
 * past 256 NCP / 40 NCF (physical cap of a 2-tier FSE; a 3-tier FSE is not sized in the RA).
 */
export function sizeDdc(endpoints800: number, netPorts = NCP_NET_PORTS, fabricPorts = NCP_FABRIC_PORTS, ncfPorts = NCF_PORTS, opts: DdcOptions = {}): DdcSizing {
  if (endpoints800 <= 0) return { ncp: 0, ncf: 0, withinRA: true, feasible: true };
  const ep400 = (opts.endpointGbps ?? 800) < 800;
  const perNcp = ep400 && !opts.railOptimized ? Math.min(netPorts, NCP_NET_PORTS_TOR_400) : netPorts;
  const ncp = Math.ceil(endpoints800 / perNcp - 1e-9);
  const maxNcp = 2 * ncfPorts;
  const maxNcf = 2 * fabricPorts;
  const minRow = ep400 ? 1 : 0;
  const rowIdx = DDC_TABLE.findIndex((r) => r.endpoints800 >= endpoints800 - 1e-9);
  const row = rowIdx >= 0 ? DDC_TABLE[Math.max(rowIdx, minRow)] : undefined;
  if (row && netPorts === NCP_NET_PORTS && fabricPorts === NCP_FABRIC_PORTS && ncfPorts === NCF_PORTS) return { ncp, ncf: row.ncf, base: row.name, withinRA: true, feasible: ncp <= maxNcp };
  const ncf = Math.max(1, Math.ceil((ncp * fabricPorts) / ncfPorts - 1e-9));
  return { ncp, ncf, withinRA: false, feasible: ncp <= maxNcp && ncf <= maxNcf };
}

/**
 * Hosts in different pods or rails cannot pool spare ports. Apply the same
 * rounding before reserving racks and before assigning endpoint cables.
 * Demand is in 800G switch ports, after accounting for breakout.
 */
export function sizeDdcPods(podPorts: readonly number[], endpointGbps: number, rails: number,
  leaf?: NetworkSwitchSpec, spine?: NetworkSwitchSpec) {
  const netPorts = leaf?.netPorts ?? NCP_NET_PORTS;
  const fabricPorts = leaf?.fabricPorts ?? NCP_FABRIC_PORTS;
  const ncfPorts = spine?.fabricPorts ?? spine?.ports ?? NCF_PORTS;
  const perNcp = endpointGbps < 800 && rails <= 1 ? Math.min(netPorts, NCP_NET_PORTS_TOR_400) : netPorts;
  const counts = podPorts.map(ports => leavesForPorts(ports, perNcp, rails));
  const leaves = counts.reduce((sum, n) => sum + n, 0);
  const totalPorts = podPorts.reduce((sum, n) => sum + n, 0);
  const ddc = sizeDdc(totalPorts, netPorts, fabricPorts, ncfPorts, { endpointGbps, railOptimized: rails > 1 });
  const ncf = Math.max(ddc.ncf, Math.ceil(leaves * fabricPorts / ncfPorts - 1e-9));
  const feasible = ddc.feasible && leaves <= DDC_MAX_NCP && ncf <= DDC_MAX_NCF;
  return { counts, leaves, ncf, perNcp, fabricPorts, ncfPorts, totalPorts, ddc, feasible };
}
