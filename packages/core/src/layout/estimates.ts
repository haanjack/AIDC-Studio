import { sizeDdcPods } from '../engines/ddc.ts';
import { getCatalogItem } from '../catalog/catalog.ts';
import { breakoutFactor, nicPlaneCount, physicalPlaneCount, rackGroups, railsForDomain, sizeFabricFromPodPorts } from '../engines/radix.ts';
import type { CatalogItem, ClosWiringPolicy } from '../model/types.ts';

/**
 * Quick sizing estimates used by the layout generator to reserve floor positions.
 * The full engines (power / cooling / network) refine these numbers during analysis.
 */

/** Usable switches per network rack, limited by rack units and an air-cooled power envelope. */
export function switchesPerNetworkRack(sw: CatalogItem, rack: CatalogItem = getCatalogItem('network-rack-48u'), maxRackKW = 35): number {
  const ru = sw.switch?.rackUnits ?? 1;
  const byRu = Math.floor((rack.rackUnits ?? 42) / ru);
  const byPower = Math.floor(maxRackKW / Math.max(sw.power?.nameplateKW ?? 1, 0.05));
  return Math.max(1, Math.min(byRu, byPower));
}

/**
 * Leaf switches needed for N endpoint ports with a given downlink:uplink oversubscription.
 * Same math as the network engine (engines/radix.ts): optional `gpuRack` adds rail rounding and breakout so the
 * generator reserves the racks the engine will actually fill (identical to v0.1 for the GB300 + Q3400 reference).
 */
export function leafSwitchesFor(endpoints: number, sw: CatalogItem, oversubscription: number, gpuRack?: CatalogItem, planeCount = 1, planesPerNic = 1, rackLocal = false, wiring?: ClosWiringPolicy, rackPorts?: readonly number[], railOptimized = true) {
  const r = estimateFabric(endpoints, 1, sw, oversubscription, gpuRack, false, planeCount, planesPerNic, sw, rackLocal, wiring, rackPorts, railOptimized);
  return {leaves: r.leaves, downPerLeaf: r.downPerLeaf, upPerLeaf: r.upPerLeaf};
}

/** Switch ports consumed by one endpoint rack on one physical plane. */
export function scaleOutRackPorts(item: CatalogItem, sw: CatalogItem, planeCount = 1, planesPerNic = 1): number {
  const c = item.compute;
  if (!c) return 0;
  const lanes = nicPlaneCount(planesPerNic);
  return c.gpus * c.scaleOutPortsPerGpu * lanes / physicalPlaneCount(planeCount)
    * breakoutFactor(c.scaleOutPortGbps / lanes, sw.switch?.portGbps ?? c.scaleOutPortGbps);
}

function estimateFabric(endpointsPerPod: number, pods: number, sw: CatalogItem, oversubscription: number, gpuRack: CatalogItem | undefined, joined: boolean, planeCount: number, planesPerNic: number, spineSw: CatalogItem, rackLocal: boolean, wiring?: ClosWiringPolicy, rackPorts?: readonly number[], railOptimized = true) {
  const planes = physicalPlaneCount(planeCount), b = nicPlaneCount(planesPerNic);
  const k = sw.switch?.ports ?? 64, spineK = spineSw.switch?.ports ?? k;
  const c = gpuRack?.compute;
  const rails = rackLocal || !railOptimized ? 1 : Math.max(1, Math.floor((c?.railsPerNode || railsForDomain(c?.scaleUp.domainSize ?? 0)) * b / planes));
  const breakout = c ? breakoutFactor(c.scaleOutPortGbps / b, sw.switch?.portGbps ?? c.scaleOutPortGbps) : 1;
  const perPod = endpointsPerPod * b / planes * breakout;
  let switchPortsByPod = Array.from({length: pods}, () => perPod);
  const groupSize = wiring?.racksPerLeafGroup;
  if (!rackLocal && groupSize && Number.isSafeInteger(groupSize) && groupSize > 0) {
    // The layout passes actual rack demands, including any companion accelerators.
    const fullRack = gpuRack && scaleOutRackPorts(gpuRack, sw, planes, b);
    const perRack = rackPorts ?? (fullRack ? Array.from({length: Math.ceil(perPod / fullRack)}, (_, i) => Math.min(fullRack, perPod - i * fullRack)) : [perPod]);
    const demands = Array.from({length: pods}, () => perRack.filter(ports => ports > 0)).flat();
    switchPortsByPod = rackGroups(demands, groupSize).map(group => group.reduce((a, b) => a + b, 0));
  }
  if (sw.switch?.fabric === 'drivenets-fse') {
    const r = sizeDdcPods(switchPortsByPod, (c?.scaleOutPortGbps ?? 800) / b, rails,
      sw.switch, spineSw.id === sw.id ? undefined : spineSw.switch);
    return {leaves: r.leaves * planes, spines: r.leaves > 1 ? r.ncf * planes : 0, cores: 0,
      tiers: r.leaves > 1 ? 2 as const : 1 as const, downPerLeaf: r.perNcp, upPerLeaf: r.fabricPorts};
  }
  const opts = {switchPortsByPod, rails, k, spineK, oversubscription, wiring};
  let r = sizeFabricFromPodPorts(opts);
  if (joined && planes === 1 && r.tiers >= 2) {
    const reserve = r.tiers === 3 ? r.spines * Math.floor(spineK / 2) : r.leaves * r.upPerLeaf;
    r = sizeFabricFromPodPorts({...opts, extraSpinePorts: reserve, tiers: r.tiers as 2 | 3});
  }
  return {...r, spines: r.spines * planes, cores: r.cores * planes, leaves: r.leaves * planes};
}

export function spineSwitchesFor(endpointsPerPod: number, pods: number, sw: CatalogItem, oversubscription: number, gpuRack?: CatalogItem, joined = false, planeCount = 1, planesPerNic = 1, spineSw = sw, rackLocal = false, wiring?: ClosWiringPolicy | 'dgx-b300' | 'gb300-superpod', rackPorts?: readonly number[], railOptimized = true) {
  const {spines, cores, tiers, leaves} = estimateFabric(endpointsPerPod, pods, sw, oversubscription, gpuRack, joined, planeCount, planesPerNic, spineSw, rackLocal, typeof wiring === 'string' ? {uniformSpineLinks: true} : wiring, rackPorts, railOptimized);
  return {spines, cores, tiers, leaves};
}

/** Air-side heat (kW) a catalog item rejects into the room at nameplate. */
export function airHeatKW(item: CatalogItem): number {
  const p = item.power?.nameplateKW ?? 0;
  const lf = item.cooling?.liquidFraction ?? 0;
  if (item.category === 'cdu') return p * 0.15; // pump motor losses to room
  if (item.category === 'crah') return 0; // fan heat is netted into CRAH capacity
  return p * (1 - lf);
}

export function liquidHeatKW(item: CatalogItem): number {
  const p = item.power?.nameplateKW ?? 0;
  return p * (item.cooling?.liquidFraction ?? 0);
}

/**
 * Block-redundant (DR) UPS: blocks of s = ⌈n/4⌉ modules, K = ⌈n/s⌉ equal active blocks, plus one catcher block of the same size
 * (fix v2 2차, QA: the unit count said 4 × 3 + 3 while the one-line drew two half-N blocks).
 */
export function upsBlocks(n: number): { blockModules: number; activeBlocks: number } {
  const blockModules = Math.max(1, Math.ceil(n / 4));
  return { blockModules, activeBlocks: Math.max(1, Math.ceil(n / blockModules)) };
}

export function redundantCount(n: number, redundancy: string): number {
  if (n <= 0) return 0;
  switch (redundancy) {
    case 'N':
      return n;
    case 'N+1':
      return n + 1;
    case 'N+2':
      return n + 2;
    case '2N':
      return 2 * n;
    case '2N+1':
      return 2 * n + 1;
    case 'DR':
    case 'block-redundant': {
      const b = upsBlocks(n);
      return (b.activeBlocks + 1) * b.blockModules;
    }
    default:
      return n + 1;
  }
}
