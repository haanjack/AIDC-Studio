// Port-level cable schedule (stream T2 data; T7 formats it as HTML + CSV). DECISIONS-v2-2 §B, F5; docs/research/r2-ops.md §1.
//
// One row per physical cable, expanded from the analysis cable runs (bundles) — Σ rows = Σ CableRun.count, always.
//
// Deterministic numbering (same project → same schedule):
//   switch units   every rack's switches (analysis.network.rackLoads) are stacked from the top of the rack in the order the rack-plan
//                  deliverable uses (deploy/rackplan.ts umapFor: role name, then catalog id); a unit's U is the lowest RU it occupies.
//   switch ports   downlinks P1…Pd first, uplinks P(d+1)…P(d+u) (tier counts from analysis.network.fabrics); when the link is slower
//                  than the switch port (breakout) lanes are numbered P12/1, P12/2. Same-rail leaves share NICs, ties in U order.
//   node NICs      endpoint racks are split into nodes (compute.nodesPerRack; NVL72 compute trays at their public-spec U positions,
//                  catalog meta.umap node entries for composed racks, top-down HGX servers otherwise); NIC names per network:
//                  be<i> scale-out, fe<i> front-end, st<i> storage, bmc / oob<i> management; network racks give each switch's mgmt0.
//   runs           processed in tier order (endpoint-leaf, leaf-spine, spine-core, uplink, inter-hall), then fabric, source tag,
//                  destination tag, cable type.
// Identifiers (r2-ops.md §1.3; "TIA-606 format reference" only — the standard text was not checked, no compliance is claimed):
//   rack  H<hall#>.<rack tag>          device  <rack>-U<u>          port  <device>:P<n>[/<lane>] | <device>:<nic>
//   cable <net>-H<hall#>-<seq6>        net = BE (IB for InfiniBand) · FE · ST · OOB · SS (inter-hall super-spine trunk)
//   seq   numbered per (net, hall) in (source rack, source U, source port) order; BSN = index of the (source rack, destination rack,
//         cable type, length) bundle in the same order (NVIDIA DU-10438 §5.2.3 / §6.4.2: labels carry source, destination, port,
//         cable type / length and the BSN; identical text at both ends, near end first).
import { computeNodeCount } from '../catalog/managementPorts.ts';
import { rackSlotMap, slotMapNodeU, managementPortU, type RackSlotMap } from '../layout/rackContents.ts';
import { rackDeviceDepthIssues, rackMountingFrame } from '../layout/rackDevices.ts';
import { cableTypes, findCatalogItem } from '../catalog/catalog.ts';
import { resolveCatalog, withCatalog } from '../catalog/registry.ts';
import { nicPlaneCount, physicalPlaneCount } from './radix.ts';
import type { CableRun, CableScheduleRow, CatalogItem, EquipmentInstance, FabricAnalysis, Project, ProjectAnalysis } from '../model/types.ts';

export type FabricKey = 'scale-out' | 'frontend' | 'storage' | 'oob';

/** A physical switch at a U position inside a rack (derived from rackLoads). */
export interface SwitchUnit {
  plane?: number;
  id: string;
  rackId: string;
  rackTag: string;
  hallId: string;
  fabric: string;
  fabricKey: FabricKey;
  role: 'leaf' | 'spine' | 'core';
  /** super-spine of a joined (multi-hall) cluster */
  interHall: boolean;
  catalogId: string;
  /** lowest RU occupied */
  u: number;
  ports: number;
  portGbps: number;
  downlinks: number;
  uplinks: number;
  podId?: string;
  clusterId?: string;
  /** index within (hall, fabricKey, role) in rack ID / U order — the loopback / ASN / hostname index */
  index: number;
  /** rail-optimized scale-out leaf: rail served (leaf i of its pod and plane in rack ID / U order → i mod rails) */
  rail?: number;
  rails?: number;
}

const PREFIX_KEY: Record<string, FabricKey> = { 'Scale-out': 'scale-out', 'Front-end': 'frontend', Storage: 'storage', OOB: 'oob' };
const RUN_KEY = /^cr-(scale-out|frontend|storage|oob)-/;
const TIER_ORDER: Record<string, number> = { 'endpoint-leaf': 0, 'leaf-spine': 1, 'spine-core': 2, uplink: 3, 'inter-hall': 4, direct: 0 };

export const fabricKeyOfRun = (r: CableRun): FabricKey => ((r as CableRun & { fabricKey?: FabricKey }).fabricKey ?? (RUN_KEY.exec(r.id)?.[1] as FabricKey | undefined) ?? 'scale-out');

/** `Scale-out · <label>` → { key, label } */
export function splitFabricName(name: string): { key: FabricKey; label: string } {
  const i = name.indexOf(' · ');
  const prefix = i >= 0 ? name.slice(0, i) : name;
  return { key: PREFIX_KEY[prefix] ?? 'scale-out', label: i >= 0 ? name.slice(i + 3) : name };
}

function fabricFor(analysis: ProjectAnalysis, key: FabricKey, label: string): FabricAnalysis | undefined {
  return analysis.network.fabrics.find((f) => {
    const s = splitFabricName(f.name);
    return s.key === key && s.label === label;
  });
}

const hallCode = (project: Project, hallId: string) => `H${Math.max(0, project.halls.findIndex((h) => h.id === hallId)) + 1}`;

/** Every switch unit with its U position and port split, in stable rack ID order. */
export function buildSwitchUnits(project: Project, analysis: ProjectAnalysis): SwitchUnit[] {
  return withCatalog(resolveCatalog(project), () => buildSwitchUnitsInner(project, analysis));
}

function buildSwitchUnitsInner(project: Project, analysis: ProjectAnalysis): SwitchUnit[] {
  const eq = new Map(project.equipment.map((e) => [e.id, e]));
  const loads = [...(analysis.network.rackLoads ?? [])].filter((l) => l.switches.length > 0 && eq.has(l.rackId));
  loads.sort((a, b) => a.rackId.localeCompare(b.rackId));
  const units: SwitchUnit[] = [];
  const counters = new Map<string, number>();
  for (const load of loads) {
    const rack = eq.get(load.rackId)!;
    const rackItem = findCatalogItem(rack.catalogId);
    if (!rackItem) continue;
    const switches = load.switches.map(sw => ({
      ...sw,
      fabricKey: sw.fabricKey ?? analysis.network.fabrics.map(f => splitFabricName(f.name)).find(s => s.label === sw.fabric)?.key ?? 'scale-out',
    }));
    const map = rackSlotMap(rackItem, switches, findCatalogItem, { ruCapacity: load.ruCapacity });
    if (!rackMountingFrame(rackItem, map).fitsHeight) continue;
    const unmounted = new Set(rackDeviceDepthIssues(rackItem, map, findCatalogItem).map(issue => issue.slot));
    for (const slot of map.slots) {
      const { uStart: u, networkSwitch: sw } = slot;
      if (!sw || unmounted.has(slot)) continue;
      const item = findCatalogItem(sw.catalogId);
      const key = sw.fabricKey as FabricKey;
      const fab = fabricFor(analysis, key, sw.fabric);
      const ports = item?.switch?.ports ?? fab?.tiers[0]?.portsPerSwitch ?? 64;
      let downlinks = ports;
      let uplinks = 0;
      const railsOf = sw.role === 'leaf' && key === 'scale-out' && fab?.rails && fab.rails > 1 && rackItem?.category !== 'gpu-rack' ? fab.rails : undefined;
      if (fab) {
        const leafT = fab.tiers[0];
        const upperT = fab.tiers.slice(1);
        if (sw.role === 'leaf' && leafT) {
          downlinks = leafT.downlinks;
          uplinks = leafT.uplinks;
        } else if (sw.role === 'spine' && upperT[0]) {
          downlinks = upperT[0].downlinks;
          uplinks = upperT[0].uplinks;
        } else if (sw.role === 'core') {
          const t = sw.interHall ? upperT.find((x) => /super/i.test(x.name)) : upperT.find((x) => /core/i.test(x.name));
          downlinks = t?.downlinks ?? ports;
          uplinks = t?.uplinks ?? 0;
        }
      }
      // fix v2 2차 (QA OOB): a management leaf's uplinks are its dedicated uplink ports (SN2201: 4 × 100G), not the tier's split
      if (key === 'oob' && sw.role === 'leaf') uplinks = item?.switch?.uplinkPorts ?? (uplinks > 0 ? uplinks : 4);
      const ck = `${rack.hallId}|${key}|${sw.role}|${sw.interHall ? 'ih' : ''}`;
      const index = counters.get(ck) ?? 0;
      counters.set(ck, index + 1);
      units.push({
        id: `${rack.id}-U${u}`,
        rackId: rack.id,
        rackTag: rack.tag,
        hallId: rack.hallId,
        fabric: sw.fabric,
        fabricKey: key,
        role: sw.role,
        interHall: !!sw.interHall,
        catalogId: sw.catalogId,
        u,
        ports,
        portGbps: item?.switch?.portGbps ?? 400,
        downlinks,
        uplinks,
        podId: sw.podId,
        clusterId: sw.clusterId,
        ...(sw.plane ? { plane: sw.plane } : {}),
        index,
        ...(railsOf ? { rails: railsOf } : {}),
      });
    }
  }
  // rails: position of each rail-aligned leaf within its (hall, cluster, pod) in the order above — mirrors engines/network.ts
  const railPos = new Map<string, number>();
  for (const u of units) {
    if (!u.rails) continue;
    const k = `${u.hallId}|${u.clusterId ?? ''}|${u.fabric}|${u.plane ?? ''}|${u.podId ?? ''}`;
    const i = railPos.get(k) ?? 0;
    railPos.set(k, i + 1);
    u.rail = i % u.rails;
  }
  return units;
}

/** Lowest RU of node `i` in an endpoint rack (undefined when the rack model has no known elevation). Area D2: a view over the
 *  shared resolver layout/rackContents.ts rackSlotMap (NVL72 = vendor user-guide tray order), so drawings, rack plan and cable schedule agree. */
const nodeMapCache = new WeakMap<CatalogItem, RackSlotMap>();
export function nodeU(item: CatalogItem, i: number): number | undefined {
  if (item.category !== 'gpu-rack' && item.category !== 'storage-rack' && !Array.isArray(item.meta?.umap)) return undefined;
  if (!item.compute && !Array.isArray(item.meta?.umap)) return undefined;
  let map = nodeMapCache.get(item);
  if (!map) {
    map = rackSlotMap(item, undefined, findCatalogItem);
    nodeMapCache.set(item, map);
  }
  return slotMapNodeU(map, i);
}

/** Resolve storage and management addresses as well as explicit U positions. */
export function cablePortU(equipment: EquipmentInstance | undefined, port: string, lookup: (id: string) => CatalogItem | undefined = findCatalogItem): number | undefined {
  if (port.startsWith('U')) return Number(/^U(\d+):/.exec(port)?.[1]) || undefined;
  if (!equipment || !(port.startsWith('N') || port.startsWith('MGMT'))) return undefined;
  const item = lookup(equipment.catalogId);
  if (item?.category === 'mgmt-rack') return managementPortU(rackSlotMap(item, undefined, lookup), port);
  if (item?.category !== 'storage-rack') return undefined;
  const node = /^N(\d+):/.exec(port);
  return node ? nodeU(item, Number(node[1]) - 1) : undefined;
}

interface PortCursor {
  down: number;
  downLinks: number;
  up: number;
}

const portCap = (u: SwitchUnit, side: 'down' | 'up') => (side === 'down' ? u.downlinks : u.uplinks);

/** Build the per-cable schedule; rows are sorted by (net, hall, source rack, source U, source port). */
export function buildCableSchedule(project: Project, analysis: ProjectAnalysis): CableScheduleRow[] {
  return [...iterateCableSchedule(project, analysis)];
}

/** Allocate ports before returning an iterable so iteration itself does not depend on the active catalog. */
export function iterateCableSchedule(project: Project, analysis: ProjectAnalysis): Iterable<CableScheduleRow> {
  const plan = analysis.network.cablePlan;
  return plan ? (function* () {
    for (const row of plan.rows) if (row.state === 'active') yield row;
  })() : withCatalog(resolveCatalog(project), () => generatedCableRows(project, analysis));
}

/** The automatic baseline is kept separate so expert changes never get applied twice. */
export function buildGeneratedCableSchedule(project: Project, analysis: ProjectAnalysis): CableScheduleRow[] {
  return withCatalog(resolveCatalog(project), () => [...generatedCableRows(project, analysis)]);
}

function generatedCableRows(project: Project, analysis: ProjectAnalysis): Iterable<CableScheduleRow> {
  const catalog = resolveCatalog(project);
  const lookupItem = (id: string) => catalog.items.get(id) ?? findCatalogItem(id);
  const eq = new Map(project.equipment.map((e) => [e.id, e]));
  const units = buildSwitchUnits(project, analysis);
  const unitsByRack = new Map<string, SwitchUnit[]>();
  for (const u of units) {
    const arr = unitsByRack.get(u.rackId) ?? [];
    arr.push(u);
    unitsByRack.set(u.rackId, arr);
  }
  // fill order inside a rack: top unit first
  for (const arr of unitsByRack.values()) arr.sort((a, b) => b.u - a.u);
  const cursors = new Map<string, PortCursor>();
  const cursor = (u: SwitchUnit) => {
    let c = cursors.get(u.id);
    if (!c) cursors.set(u.id, (c = { down: 0, downLinks: 0, up: 0 }));
    return c;
  };
  // breakout port being filled per unit side (lanes of one link speed); a port is never shared by a whole-port link and breakout
  // lanes (integration v2 2차: FE spines carried FE leaf uplinks on P17… and OOB 4 × 100G uplink lanes on the same P17/1…)
  const openPort = new Map<string, { port: number; lanes: number; next: number }>();
  const cableName = new Map(cableTypes().map((t) => [t.id, t]));
  const scaleOuts=new Map(project.halls.flatMap(h=>(h.installedSuFabrics??[]).map(group=>[group.id,group.scaleOut] as const)));
  const scaleOutFor=(rack:EquipmentInstance)=>scaleOuts.get(String(rack.meta?.suFabricId??''))??project.network.scaleOut;

  const pick = (rackId: string, key: FabricKey, roles: ('leaf' | 'spine' | 'core')[], interHall?: boolean, plane?: number) => {
    const list = unitsByRack.get(rackId) ?? [];
    for (const role of roles) {
      const hit = list.filter((u) => u.fabricKey === key && u.role === role && u.plane === plane && (interHall === undefined || u.interHall === interHall));
      if (hit.length) return hit;
    }
    return [];
  };

  const lanesFor = (u: SwitchUnit, linkGbps: number) => (linkGbps > 0 && linkGbps < u.portGbps ? Math.max(1, Math.round(u.portGbps / linkGbps)) : 1);
  /** true when `u` can take one more link on `side` (a partly filled breakout port of the same lane count, or a free port) */
  const hasRoom = (u: SwitchUnit, side: 'down' | 'up', linkGbps: number) => {
    const lanes = lanesFor(u, linkGbps);
    if (lanes > 1 && openPort.has(`${u.id}|${side}|${lanes}`)) return true;
    const c = cursor(u);
    return (side === 'down' ? c.down : c.up) < portCap(u, side);
  };
  /** next port of `u` on `side`; never numbers past the side's range (fix v2 2차, QA B3) — callers check hasRoom first */
  const takeOn = (u: SwitchUnit, side: 'down' | 'up', linkGbps: number): string => {
    const lanes = lanesFor(u, linkGbps);
    const c = cursor(u);
    if (side === 'down') c.downLinks++;
    const ok = `${u.id}|${side}|${lanes}`;
    const open = lanes > 1 ? openPort.get(ok) : undefined;
    let index: number;
    let lane = 1;
    if (open) {
      index = open.port;
      lane = open.next++;
      if (open.next > lanes) openPort.delete(ok);
    } else {
      index = side === 'down' ? c.down : c.up;
      if (side === 'down') c.down++;
      else c.up++;
      if (lanes > 1) openPort.set(ok, { port: index, lanes, next: 2 });
    }
    const p = index + 1 + (side === 'up' ? u.downlinks : 0);
    // management (OOB) switches carry dedicated uplink ports beyond the access radix (e.g. 48 × 1G + 4 × 100G) → UP1, UP2 …
    const name = side === 'up' && u.fabricKey === 'oob' && p > u.ports ? `UP${p - u.ports}` : `P${p}`;
    return lanes > 1 ? `${name}/${lane}` : name;
  };
  const end = (u: SwitchUnit | undefined, port: string) => ({ u: u?.u, port: u ? `U${u.u}:${port}` : '?' });

  // switch ↔ switch striping (fix v2 2차, QA B1): cable j of a run goes to lower unit F[j mod n_f] (skipping full units) and to the
  // upper unit with the fewest links from that lower unit so far (ties: fewest used ports, then rack order) — a Clos, not a fill
  const pairCount = new Map<string, number>();
  const stripe = (lower: SwitchUnit[], upper: SwitchUnit[], gbps: number, j: number): [{ u?: number; port: string }, { u?: number; port: string }] => {
    // lower: most free uplink ports first (a unit that took a rounding remainder in an earlier bundle yields to the others, so no
    // unit fills up before the last upper rack), ties in round-robin order from j
    let lo: SwitchUnit | undefined;
    let loRoom = -1;
    for (let t = 0; t < lower.length; t++) {
      const cand = lower[(j + t) % lower.length];
      if (!hasRoom(cand, 'up', gbps)) continue;
      const room = cand.uplinks - cursor(cand).up;
      if (room > loRoom) {
        lo = cand;
        loRoom = room;
      }
    }
    let hi: SwitchUnit | undefined;
    let best = Infinity;
    let bestUsed = Infinity;
    for (const cand of upper) {
      if (!hasRoom(cand, 'down', gbps)) continue;
      const pc = lo ? pairCount.get(`${lo.id}|${cand.id}`) ?? 0 : 0;
      const used = cursor(cand).down;
      if (pc < best || (pc === best && used < bestUsed)) {
        hi = cand;
        best = pc;
        bestUsed = used;
      }
    }
    if (lo && hi) pairCount.set(`${lo.id}|${hi.id}`, (pairCount.get(`${lo.id}|${hi.id}`) ?? 0) + 1);
    return [end(lo, lo ? takeOn(lo, 'up', gbps) : '?'), end(hi, hi ? takeOn(hi, 'down', gbps) : '?')];
  };

  interface NicLayout {
    nodes: number;
    perNode: number;
    lanes: number;
    nicsPerNode: number;
  }
  const nicLayout = (item: CatalogItem | undefined, key: FabricKey, linkGbps: number): NicLayout | undefined => {
    const c = item?.compute;
    if (!c) return undefined;
    const nodes = computeNodeCount(c);
    const nics = key === 'scale-out' ? c.gpus * c.scaleOutPortsPerGpu : key === 'frontend' ? c.frontendPorts : key === 'storage' ? c.storagePorts : (c.oobPorts ?? nodes);
    const nicGbps = key === 'scale-out' ? c.scaleOutPortGbps : key === 'frontend' ? c.frontendPortGbps : key === 'storage' ? c.storagePortGbps : 1;
    const nicsPerNode = Math.max(1, Math.round(nics / nodes));
    const lanes = linkGbps > 0 && nicGbps > linkGbps ? Math.max(1, Math.round(nicGbps / linkGbps)) : 1;
    return { nodes, perNode: nicsPerNode * lanes, lanes, nicsPerNode };
  };
  const nicAt = (rack: EquipmentInstance, item: CatalogItem, key: FabricKey, L: NicLayout, k: number): { u?: number; port: string; nic: number } => {
    const prefix0 = key === 'scale-out' ? 'be' : key === 'frontend' ? 'fe' : key === 'storage' ? 'st' : 'oob';
    // backlog T3 (2): ports beyond nodes × NICs per node (e.g. 26 OOB ports on 18 nodes → 1 BMC per node + 8 rack-level management
    // ports) were clamped onto the last node and reused its name (`N18:bmc` on 9 cables). They are rack-level ports with their own names.
    if (k >= L.nodes * L.perNode) {
      const x = k - L.nodes * L.perNode + 1;
      return { port: key === 'oob' ? `MGMT${x}` : `X${x}:${prefix0}`, nic: -1 };
    }
    const node = Math.floor(k / L.perNode);
    const within = k - node * L.perNode;
    const nic = Math.floor(within / L.lanes);
    const lane = (within % L.lanes) + 1;
    const prefix = key === 'scale-out' ? 'be' : key === 'frontend' ? 'fe' : key === 'storage' ? 'st' : 'oob';
    const nicName = key === 'oob' && L.nicsPerNode === 1 ? 'bmc' : `${prefix}${nic}`;
    // Default storage endpoints are persisted as N01:st0 etc. Keep their identity independent of the shelf position.
    const addressU = item.category === 'storage-rack' && !Array.isArray(item.meta?.umap) ? undefined : nodeU(item, node);
    return { u: addressU, port: `N${String(node + 1).padStart(2, '0')}:${nicName}${L.lanes > 1 ? `/${lane}` : ''}`, nic };
  };

  const nicCursors = new Map<string, number>();
  const planeSlots = new Map<string, number[]>();
  const slotsForPlane = (L: NicLayout, plane: number, rack:EquipmentInstance): number[] => {
    const so=scaleOutFor(rack),b=nicPlaneCount(so.planesPerNic),groups=physicalPlaneCount(so.planes)/b;
    const key=`${L.nodes}|${L.perNode}|${L.lanes}|${plane}|${b}|${groups}`;
    const cached=planeSlots.get(key); if(cached)return cached;
    const group = Math.floor((plane - 1) / b), subplane = (plane - 1) % b;
    const slots=Array.from({length:L.nodes*L.perNode},(_,k)=>k).filter(k=>{
      const nic=Math.floor((k%L.perNode)/L.lanes), lane=k%L.lanes;
      return nic%groups===group && Math.floor(lane/(L.lanes/b))===subplane;
    });
    planeSlots.set(key,slots);return slots;
  };
  const takeNic = (rack: EquipmentInstance, key: FabricKey, linkGbps: number, plane?: number): { u?: number; port: string } => {
    const item = findCatalogItem(rack.catalogId);
    const ck = `${rack.id}|${key}|${plane ?? ''}`;
    const k = nicCursors.get(ck) ?? 0;
    nicCursors.set(ck, k + 1);
    const L = nicLayout(item, key, linkGbps);
    if (!L || !item) {
      // network racks: management port of each switch unit (top-down); other endpoints: numbered mgmt ports
      const sws = unitsByRack.get(rack.id) ?? [];
      if (key === 'oob' && k < sws.length) return { u: sws[k].u, port: `U${sws[k].u}:mgmt0` };
      return { port: `MGMT${k + 1 - (key === 'oob' ? sws.length : 0)}` };
    }
    if (key === 'oob') {
      const mounted = unitsByRack.get(rack.id) ?? [];
      const localManagement = mounted.some(unit => unit.fabricKey === 'oob' && unit.podId?.startsWith('rack-access:'));
      const rackPorts = item.compute?.oobPorts ?? L.nodes;
      if (localManagement && k >= rackPorts) {
        const unit = mounted.filter(unit => unit.fabricKey !== 'oob')[k - rackPorts];
        if (unit) return { u: unit.u, port: `U${unit.u}:mgmt0` };
      }
    }
    const index = plane ? slotsForPlane(L,plane,rack)[k] ?? L.nodes*L.perNode+k : k;
    const n = nicAt(rack, item, key, L, index);
    return { u: n.u, port: n.port };
  };

  // rail-aligned NICs (fix v2 2차, QA B2): per endpoint rack, NIC slots queued by rail (NIC index mod rails)
  const railQueues = new Map<string, { q: number[][]; next: number[]; extra: number; L: NicLayout; item: CatalogItem }>();
  const takeRailed = (rack: EquipmentInstance, toRackId: string, gbps: number, wantRail?: number, plane?: number, leafGroupId?: string): [{ u?: number; port: string }, { u?: number; port: string }] | undefined => {
    const mounted = pick(toRackId, 'scale-out', ['leaf'], undefined, plane);
    const leaves = leafGroupId ? mounted.filter(unit => unit.podId === leafGroupId) : mounted;
    const R = leaves.find((u) => u.rails)?.rails;
    if (!R) return undefined;
    const item = findCatalogItem(rack.catalogId);
    const L = nicLayout(item, 'scale-out', gbps);
    if (!L || !item) return undefined;
    const so=scaleOutFor(rack),queueKey = `${rack.id}|${plane ?? ''}`, groups = plane ? physicalPlaneCount(so.planes)/nicPlaneCount(so.planesPerNic) : 1;
    let st = railQueues.get(queueKey);
    if (!st) {
      const q = Array.from({ length: R }, () => [] as number[]);
      for (const k of plane ? slotsForPlane(L,plane,rack) : Array.from({length:L.nodes*L.perNode},(_,k)=>k)) {
        const nic = Math.floor((k % L.perNode) / L.lanes);
        q[Math.floor(nic / groups) % R].push(k);
      }
      st = { q, next: new Array<number>(R).fill(0), extra: L.nodes * L.perNode, L, item };
      railQueues.set(queueKey, st);
    }
    const podLeaves = leaves.filter((u) => u.podId === rack.podId);
    const cands = (podLeaves.length ? podLeaves : leaves).filter((u) => u.rail !== undefined && hasRoom(u, 'down', gbps));
    const left = (r: number) => st!.q[r].length - st!.next[r];
    let rail = -1;
    // the analysis fixes cables per rail for the bundle (CableRun.railCounts); otherwise the rail with the most NIC slots left
    if (wantRail !== undefined) {
      if (wantRail < R && left(wantRail) > 0) rail = wantRail;
    }
    else for (const u of cands) if (left(u.rail!) > 0 && (rail < 0 || left(u.rail!) > left(rail) || (left(u.rail!) === left(rail) && u.rail! < rail))) rail = u.rail!;
    let leaf: SwitchUnit | undefined;
    let k: number;
    if (rail >= 0) {
      // The rack allocation already balanced this rail across racks. Balance its local
      // units across all runs, counting individual NIC links even on a breakout port.
      for (const u of cands) {
        if (u.rail === rail && (!leaf || cursor(u).downLinks < cursor(leaf).downLinks)) leaf = u;
      }
      k = st.q[rail][st.next[rail]++];
    } else {
      // Surface a missing match as unresolved. Never silently substitute another rail.
      k = st.extra++;
    }
    const n = nicAt(rack, st.item, 'scale-out', st.L, k);
    return [{ u: n.u, port: n.port }, end(leaf, leaf ? takeOn(leaf, 'down', gbps) : '?')];
  };

  const runs = [...analysis.network.cableRuns].filter((r) => eq.has(r.fromId) && eq.has(r.toId));
  runs.sort((a, b) => {
    const ea = eq.get(a.fromId)!;
    const eb = eq.get(b.fromId)!;
    return (
      (TIER_ORDER[a.tier ?? 'endpoint-leaf'] ?? 9) - (TIER_ORDER[b.tier ?? 'endpoint-leaf'] ?? 9) ||
      fabricKeyOfRun(a).localeCompare(fabricKeyOfRun(b)) ||
      a.fabric.localeCompare(b.fabric) ||
      ea.id.localeCompare(eb.id) ||
      a.toId.localeCompare(b.toId) ||
      a.cableTypeId.localeCompare(b.cableTypeId) ||
      a.id.localeCompare(b.id)
    );
  });

  // Preserve all port assignments in a compact table. Full endpoint objects and labels are made only when a row is read.
  const columns = 5;
  const draft = new Int32Array(runs.reduce((n, r) => n + Math.max(0, Math.ceil(r.count)), 0) * columns);
  const ports: { name: string; sortKey: string }[] = [];
  const portIds = new Map<string, number>();
  const portId = (name: string) => {
    const existing = portIds.get(name);
    if (existing !== undefined) return existing;
    const id = ports.length;
    ports.push({ name, sortKey: name.replace(/\d+/g, (digits) => digits.padStart(5, '0')) });
    portIds.set(name, id);
    return id;
  };
  const groups = new Map<string, { net: string; hall: string; offsets: number[] }>();
  const runData: { run: CableRun; from: EquipmentInstance; to: EquipmentInstance; fromRack: string; toRack: string; key: FabricKey; tier: NonNullable<CableRun['tier']>; media: string; bundleKey: string }[] = [];
  let offset = 0;
  // round-robin offset of the lower unit per (lower rack, fabric, tier) — continues across the bundles of one rack
  const lowerOffset = new Map<string, number>();
  for (const r of runs) {
    const from = eq.get(r.fromId)!;
    const to = eq.get(r.toId)!;
    const key = fabricKeyOfRun(r);
    const tier = r.tier ?? 'endpoint-leaf';
    const gbps = r.speedGbps ?? 0;
    const net = tier === 'inter-hall' ? 'SS' : key === 'scale-out' ? (scaleOutFor(from).fabric.startsWith('ib-') ? 'IB' : 'BE') : key === 'frontend' ? 'FE' : key === 'storage' ? 'ST' : 'OOB';
    const hall = hallCode(project, from.hallId);
    const fromRack = `${hall}.${from.tag}`;
    const toRack = `${hallCode(project, to.hallId)}.${to.tag}`;
    const groupKey = `${net}|${hall}`;
    let group = groups.get(groupKey);
    if (!group) {
      group = { net, hall, offsets: [] };
      groups.set(groupKey, group);
    }
    const runIndex = runData.length;
    runData.push({ run: r, from, to, fromRack, toRack, key, tier,
      media: `${cableName.get(r.cableTypeId)?.name ?? r.cableTypeId} ${r.lengthM} m`,
      bundleKey: `${fromRack}|${toRack}|${r.cableTypeId}|${r.lengthM}` });
    let lower: SwitchUnit[] = [];
    let upper: SwitchUnit[] = [];
    if (tier === 'leaf-spine') {
      lower = pick(from.id, key, ['leaf'], undefined, r.plane);
      upper = pick(to.id, key, ['spine'], undefined, r.plane);
    } else if (tier === 'spine-core') {
      lower = pick(from.id, key, ['spine'], undefined, r.plane);
      upper = pick(to.id, key, ['core'], false, r.plane);
    } else if (tier === 'uplink') {
      lower = pick(from.id, key, ['leaf'], undefined, r.plane);
      upper = pick(to.id, 'frontend', ['spine', 'leaf']);
    } else if (tier === 'inter-hall') {
      // inter-hall trunk: hall top tier (core when the hall fabric is 3-tier, else spine) → super-spine in the zone hall
      const cores = pick(from.id, key, ['core'], false, r.plane);
      lower = cores.length ? cores : pick(from.id, key, ['spine'], undefined, r.plane);
      upper = pick(to.id, key, ['core'], true, r.plane);
    }
    const ok = `${from.id}|${key}|${r.plane ?? ''}|${tier}`;
    const railSeq = r.railCounts?.flatMap((c, rail) => new Array<number>(c).fill(rail));
    for (let i = 0; i < r.count; i++) {
      let a: { u?: number; port: string };
      let b: { u?: number; port: string };
      if (r.explicitPorts) {
        const endpoint=(port:string)=>({port,u:Number(/^U(\d+):/.exec(port)?.[1])||undefined});
        a=endpoint(r.explicitPorts.from);
        b=endpoint(r.explicitPorts.to);
      } else if (tier === 'endpoint-leaf') {
        const railed = key === 'scale-out' ? takeRailed(from, to.id, gbps, railSeq?.[i], r.plane, r.leafGroupId) : undefined;
        if (railed) [a, b] = railed;
        else {
          a = takeNic(from, key, gbps, r.plane);
          const mounted = pick(to.id, key, ['leaf'], undefined, r.plane);
          const leaves = r.leafGroupId ? mounted.filter(unit => unit.podId === r.leafGroupId) : mounted;
          const pod = leaves.filter((u) => u.podId !== undefined && u.podId === from.podId);
          const candidates = pod.length ? pod : leaves;
          const localManagement = key === 'oob' && from.id === to.id && candidates.some(unit => unit.podId?.startsWith('rack-access:'));
          const sorted = localManagement ? [...candidates].sort((a, b) => cursor(a).down - cursor(b).down) : candidates;
          const leaf = sorted.find((u) => hasRoom(u, 'down', gbps)) ?? leaves.find((u) => hasRoom(u, 'down', gbps));
          b = end(leaf, leaf ? takeOn(leaf, 'down', gbps) : '?');
        }
      } else {
        const j = lowerOffset.get(ok) ?? 0;
        lowerOffset.set(ok, j + 1);
        [a, b] = stripe(lower, upper, gbps, j);
      }
      group.offsets.push(offset);
      draft[offset++] = runIndex;
      draft[offset++] = a.u ?? 0;
      draft[offset++] = portId(a.port);
      draft[offset++] = b.u ?? 0;
      draft[offset++] = portId(b.port);
    }
  }

  // cable ids per (net, hall) in (source rack, source U, source port) order; BSN per bundle in the same order
  const portLabel = (rack: string, u: number, port: string) =>
    `${rack}${u && !port.startsWith('U') ? `-U${u}` : ''}:${port}`.replace(':U', '-U');
  const endpointPort = (u: number, port: string) => port.startsWith('U') || !u ? port : `U${u}:${port}`;
  const toLabel = (i: number) => portLabel(runData[draft[i]].toRack, draft[i + 3], ports[draft[i + 4]].name);
  const orderedGroups = [...groups.values()].sort((a, b) => a.net.localeCompare(b.net) || a.hall.localeCompare(b.hall));
  return (function* (): Generator<CableScheduleRow> {
    const bsnOf = new Map<string, number>();
    for (const { net, hall, offsets } of orderedGroups) {
      offsets.sort((a, b) => runData[draft[a]].from.tag.localeCompare(runData[draft[b]].from.tag) ||
        draft[b + 1] - draft[a + 1] || ports[draft[a + 2]].sortKey.localeCompare(ports[draft[b + 2]].sortKey) ||
        toLabel(a).localeCompare(toLabel(b)));
      for (const [index, i] of offsets.entries()) {
        const { run, from, to, fromRack, toRack, key, tier, media, bundleKey } = runData[draft[i]];
        const au = draft[i+1], ap = ports[draft[i+2]].name, bu = draft[i+3], bp = ports[draft[i+4]].name;
        const fromU = au || cablePortU(from, ap, lookupItem), toU = bu || cablePortU(to, bp, lookupItem);
        const fromPort = portLabel(fromRack, au, ap), toPort = portLabel(toRack, bu, bp);
        if (!bsnOf.has(bundleKey)) bsnOf.set(bundleKey, bsnOf.size + 1);
        const bsn = bsnOf.get(bundleKey)!;
        const cableId = `${net}-${hall}-${String(index + 1).padStart(6, '0')}`;
        const bsnTxt = `BSN ${String(bsn).padStart(4, '0')}`;
        yield {
          cableId, bsn, fabric: run.fabric, tier, fabricKey: key,
          connectionKey: JSON.stringify([key, from.id, au || undefined, ap, to.id, bu || undefined, bp]),
          fromEndpoint: { equipmentId: from.id, port: endpointPort(au, ap) },
          toEndpoint: { equipmentId: to.id, port: endpointPort(bu, bp) },
          fromRack, ...(fromU ? { fromU } : {}), fromPort,
          toRack, ...(toU ? { toU } : {}), toPort,
          cableTypeId: run.cableTypeId, lengthM: run.lengthM,
          labelA: `${cableId} ${bsnTxt} | THIS ${fromPort} | FAR ${toPort} | ${media}`,
          labelB: `${cableId} ${bsnTxt} | THIS ${toPort} | FAR ${fromPort} | ${media}`,
          ...(from.waveId ?? to.waveId ? { wave: from.waveId ?? to.waveId } : {}),
          ...(run.plane ? { plane: run.plane } : {}),
          ...(run.speedGbps ? { speedGbps: run.speedGbps } : {}),
          fromHallId: from.hallId, toHallId: to.hallId, runId: run.id,
        };
      }
    }
  })();
}

export interface CableScheduleSummary {
  cables: number;
  bundles: number;
  byNet: { net: string; cables: number; lengthM: number }[];
  /** switch port ends outside their downlink / uplink range or used twice — should be 0 */
  overflowPorts: number;
  /** cable ends without a switch unit to land on ('?') */
  unresolvedEnds: number;
}

/** Totals for the panel / document header. */
export function summarizeCableSchedule(rows: CableScheduleRow[], units?: SwitchUnit[]): CableScheduleSummary {
  const byNet = new Map<string, { net: string; cables: number; lengthM: number }>();
  const bundles = new Set<number>();
  let unresolved = 0;
  for (const r of rows) {
    const net = r.cableId.split('-')[0];
    const agg = byNet.get(net) ?? { net, cables: 0, lengthM: 0 };
    agg.cables++;
    agg.lengthM += r.lengthM;
    byNet.set(net, agg);
    if (r.bsn !== undefined) bundles.add(r.bsn);
    if (r.fromPort.endsWith(':?')) unresolved++;
    if (r.toPort.endsWith(':?')) unresolved++;
  }
  let overflow = 0;
  if (units) {
    // fix v2 2차 (QA B3): a switch end is an overflow when it lies outside its side's range (downlinks P1…Pd, uplinks P(d+1)…P(d+u),
    // UP<n> = P(ports + n)) or when the same port end is used by more than one cable
    const byDevice = new Map(units.map((u) => [`${u.hallId}|${u.rackTag}-U${u.u}`, u]));
    const seen = new Set<string>();
    for (const r of rows) {
      const sides: [string, string | undefined, 'down' | 'up'][] = r.tier === 'endpoint-leaf' ? [[r.toPort, r.toHallId, 'down']] : [[r.fromPort, r.fromHallId, 'up'], [r.toPort, r.toHallId, 'down']];
      for (const [p, hallId, side] of sides) {
        const m = /^H\d+\.(.+-U\d+):(UP|P)(\d+)(?:\/\d+)?$/.exec(p);
        if (!m) continue;
        const u = byDevice.get(`${hallId}|${m[1]}`);
        if (!u) continue;
        const n = m[2] === 'UP' ? u.ports + Number(m[3]) : Number(m[3]);
        const inRange = side === 'down' ? n >= 1 && n <= u.downlinks : n > u.downlinks && n <= u.downlinks + u.uplinks;
        if (!inRange) overflow++;
        if (seen.has(p)) overflow++;
        seen.add(p);
      }
    }
  }
  return { cables: rows.length, bundles: bundles.size, byNet: [...byNet.values()].sort((a, b) => a.net.localeCompare(b.net)), overflowPorts: overflow, unresolvedEnds: unresolved };
}
