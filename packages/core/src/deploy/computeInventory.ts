import { resolveCatalog, withCatalog } from '../catalog/registry.ts';
import { resolveClusters } from '../engines/cluster.ts';
import { nodeU } from '../engines/links.ts';
import { sceneHash } from '../scene/prims.ts';
import type { CableScheduleRow, CatalogItem, ClusterNetworkSummary, IpPlan, Project, ScaleOutNetwork } from '../model/types.ts';
import { hostnameOf, splitEndpoint, type PlanDevice } from './devices.ts';

export interface ComputeNode {
  /** Rack instance and planned server index stay stable when a display label changes. */
  id: string;
  tiaId: string;
  hostname: string;
  rackId: string;
  rackTag: string;
  rackCatalogId: string;
  hallId: string;
  clusterId: string;
  fabricId?: string;
  fabricScope: string;
  podId?: string;
  index: number;
  u?: number;
  gpus: number;
  estimated: boolean;
  platform: string;
  gpuModel: string;
  vendor: 'amd' | 'nvidia' | 'other';
  nicGbps: number;
  leafByNic: Record<string, string>;
  ipByNic: Record<string, string>;
}
export interface ComputeInventoryScope {
  id: string;
  name: string;
  scaleOut: ScaleOutNetwork;
  nodes: ComputeNode[];
}

/** Old IP plans and manually prepared schedules may use a different U for the same rack node index. */
export function computeNodeAddress(tiaId: string): string {
  return tiaId.replace(/-U\d+(?=:N\d+$)/, '');
}

function vendorOf(item: CatalogItem): ComputeNode['vendor'] {
  const label = `${item.compute?.accelerator?.vendor ?? ''} ${item.vendor ?? ''} ${item.compute?.gpuModel ?? ''}`;
  if (/amd|instinct|mi3\d\d|mi4\d\d/i.test(label)) return 'amd';
  if (/nvidia|gb\d00|h100|h200|b200|b300|rubin/i.test(label)) return 'nvidia';
  return 'other';
}

export function buildComputeInventory(project: Project, options: {
  clusterAnalysis?: readonly ClusterNetworkSummary[];
  network?: { rows: readonly CableScheduleRow[]; ipPlan: IpPlan; devices: readonly PlanDevice[] };
} = {}): ComputeInventoryScope[] {
  const { network, clusterAnalysis = [] } = options;
  const catalog = resolveCatalog(project);
  const halls = new Map(project.halls.map((hall, i) => [hall.id, { hall, number: i + 1 }]));
  const clusters = new Map(resolveClusters(project).flatMap(cluster => cluster.hallIds.map(id => [id, cluster] as const)));
  const joinedFabrics = new Set(clusterAnalysis.filter(cluster => (cluster.interHall?.trunks ?? 0) > 0).map(cluster => cluster.id));
  const byTia = new Map<string, ComputeNode>();
  const scopes = new Map<string, ComputeInventoryScope>();
  const names = new Set<string>();
  for (const rack of project.equipment) {
    const item = catalog.items.get(rack.catalogId);
    const compute = item?.compute;
    const location = halls.get(rack.hallId), cluster = clusters.get(rack.hallId);
    if (!item || item.category !== 'gpu-rack' || typeof rack.meta?.computeSlot === 'string'
      || !compute || !Number.isSafeInteger(compute.gpus) || compute.gpus <= 0 || !location || !cluster) continue;
    const vendor = vendorOf(item);
    const count = Math.min(compute.gpus, Math.max(1, compute.nodesPerRack ?? (compute.gpusPerNode ? Math.round(compute.gpus / compute.gpusPerNode) : 1)));
    if (!Number.isSafeInteger(count)) continue;
    const base = Math.floor(compute.gpus / count), remainder = compute.gpus % count;
    const fabricId = typeof rack.meta?.suFabricId === 'string' ? rack.meta.suFabricId : undefined;
    const installed = location.hall.installedSuFabrics?.find(fabric => fabric.id === fabricId);
    const scaleOut = installed?.scaleOut ?? project.network.scaleOut;
    const platform = typeof item.meta?.node === 'string' ? `node:${item.meta.node}` : `rack:${item.id}`;
    const localHallId = cluster.hallIds.length > 1 && (fabricId || !joinedFabrics.has(cluster.id)) ? rack.hallId : undefined;
    const fabricScope = JSON.stringify([cluster.id, fabricId, localHallId]);
    const profile = [cluster.id, fabricId, vendor, platform, compute.gpuModel, compute.scaleOutPortGbps, compute.scaleOutPortsPerGpu,
      ...(localHallId ? [localHallId] : [])];
    const rackScopes = new Map<number, ComputeInventoryScope>();
    const units = withCatalog(catalog, () => Array.from({ length: count }, (_, index) => nodeU(item, index)));
    for (let index = 0; index < count; index++) {
      const gpus = base + (index < remainder ? 1 : 0);
      let scope = rackScopes.get(gpus);
      if (!scope) {
        const key = JSON.stringify([...profile, gpus]);
        scope = scopes.get(key);
        if (!scope) {
          const locationName = localHallId ? [cluster.name, location.hall.name] : [cluster.name];
          scope = { id: sceneHash(key), name: [...locationName, installed?.name ?? scaleOut.fabric, `${compute.gpuModel} (${gpus} GPU/node)`].join(' · '),
            scaleOut, nodes: [] };
          scopes.set(key, scope);
        }
        rackScopes.set(gpus, scope);
      }
      const slot = `N${String(index + 1).padStart(2, '0')}`;
      const id = JSON.stringify([rack.id, index]);
      const u = units[index];
      const tiaId = `H${location.number}.${rack.tag}${u ? `-U${u}` : ''}:${slot}`;
      let hostname = hostnameOf(`h${location.number}-${rack.tag}-${slot}`).replace(/-+$/, '');
      if (names.has(hostname)) hostname = `${hostname.slice(0, 43).replace(/-+$/, '')}-${sceneHash(id)}`;
      names.add(hostname);
      const node: ComputeNode = {
        id, tiaId, hostname, rackId: rack.id, rackTag: rack.tag, rackCatalogId: rack.catalogId,
        hallId: rack.hallId, clusterId: cluster.id, fabricId, fabricScope, podId: rack.podId, index, u,
        gpus, estimated: !compute.nodesPerRack || compute.gpusPerNode !== gpus || remainder > 0,
        platform, gpuModel: compute.gpuModel, vendor, nicGbps: compute.scaleOutPortGbps, leafByNic: {}, ipByNic: {},
      };
      scope.nodes.push(node);
      byTia.set(computeNodeAddress(tiaId), node);
    }
  }
  if (network) {
    const switches = new Map(network.devices.flatMap(device => device.tia ? [[device.tia, device.hostname] as const] : []));
    for (const row of network.rows) {
      if ((row.fabricKey ?? (/^(BE|IB)-/.test(row.cableId) ? 'scale-out' : '')) !== 'scale-out'
        || (row.tier && row.tier !== 'endpoint-leaf')) continue;
      const left = splitEndpoint(row.fromPort), right = splitEndpoint(row.toPort);
      for (const [host, peer] of [[left, right], [right, left]]) {
        const node = byTia.get(computeNodeAddress(host.device)), leaf = switches.get(peer.device);
        if (node && leaf && host.port) node.leafByNic[host.port] = leaf;
      }
    }
    for (const address of network.ipPlan.hosts) {
      const node = byTia.get(computeNodeAddress(address.nodeId));
      if (node) node.ipByNic[address.nic] = address.ip.replace(/\/\d+$/, '');
    }
  }
  return [...scopes.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
