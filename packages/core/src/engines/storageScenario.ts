import { resolveCatalog, type CatalogLibrary } from '../catalog/registry.ts';
import type { ComputeNode } from '../deploy/computeInventory.ts';
import type { CatalogItem, FabricTech, Hall, NetworkAnalysis, Project, WorkloadBlueprint } from '../model/types.ts';
import { inferenceKvPayload, inferencePromptTokens } from '../workload/inference.ts';
import { storagePorts } from './storage.ts';

export function storagePromptPlan(prompt: ReturnType<typeof inferencePromptTokens>, s: StorageScenario) {
  const available = Math.max(0, prompt.input - prompt.gpuCached);
  const restored = s.cacheTier === 'off' ? 0 : s.restorePct === null ? prompt.remoteCached : available * s.restorePct / 100;
  const fresh = Math.max(0, available - restored);
  const handoff = s.pdPayload === 'full' ? prompt.input : fresh + (s.pdPayload === 'prefillRestore' ? restored : 0);
  // Restore and shared P/D traffic are already charged to the storage path.
  return { gpuCached: prompt.gpuCached, restored, fresh, handoff, transfer: s.pdRoute === 'shared' ? 0 : handoff };
}

export const storageBackends = ['object', 'rdmaFs', 'gds'] as const;
export const cacheTiers = ['off', 'host', 'remoteRam', 'storage'] as const;
export const rdmaFileSystems = ['lustre', 'beegfs', 'weka', 'nfsRdma'] as const;
export interface StorageScenario {
  backend: typeof storageBackends[number];
  filesystem: typeof rdmaFileSystems[number];
  accessFabric: 'auto' | 'storage' | 'frontend';
  cacheTier: typeof cacheTiers[number];
  pdRoute: 'scaleOut' | 'shared';
  pdPayload: 'new' | 'prefillRestore' | 'full';
  checkpointTB: number;
  writers: number;
  readers: number;
  copies: number;
  windowS: number;
  datasetGBps: number;
  datasetTB: number;
  retained: number;
  spillPct: number;
  /** Share of the non-GPU-resident prompt restored from the selected tier. Null uses the workload trace. */
  restorePct: number | null;
  /** Fixed per-request overhead, in addition to payload serialization. */
  readLatencyMs?: number;
  writeLatencyMs?: number;
  blockingSpillPct?: number;
  retentionS: number;
  warmCacheGB: number;
  dmaPerHostGBps: number;
  stagingPerHostGBps: number;
  remoteRamGBps: number;
  cacheRamGB: number;
  objectMB: number;
  kvObjectMB: number;
  objectOps: number;
  activeHosts: number | null;
  readPerServerGBps: number | null;
  writePerServerGBps: number | null;
  fabricCapGBps: number | null;
  /** Optional processing of storage payload at each target server, with an explicitly supplied service rate. */
  storageGpuGBps: number | null;
  rdmaConfirmed: boolean;
  gdsConfirmed: boolean;
  extraRackId: string;
  extraRacks: number;
}

export function defaultStorageScenario(hall: Hall, workload: WorkloadBlueprint): StorageScenario {
  const req = hall.storageRequirements;
  const defaults: StorageScenario = {
    backend: 'object', filesystem: 'lustre', accessFabric: 'auto', cacheTier: workload.inference ? 'storage' : 'off',
    pdRoute: 'scaleOut', pdPayload: 'new',
    checkpointTB: 0, writers: 1, readers: 0, copies: 1, windowS: 60, datasetGBps: 0, datasetTB: 0,
    retained: 1, spillPct: 25, restorePct: null, readLatencyMs: 0, writeLatencyMs: 0, blockingSpillPct: 0, retentionS: 60, warmCacheGB: 0,
    dmaPerHostGBps: 32, stagingPerHostGBps: 16, remoteRamGBps: 50, cacheRamGB: 256,
    objectMB: 8, kvObjectMB: 1, objectOps: 2000, activeHosts: null, readPerServerGBps: null, writePerServerGBps: null,
    fabricCapGBps: null, storageGpuGBps: null,
    rdmaConfirmed: false, gdsConfirmed: false, extraRackId: 'storage-rack-afa', extraRacks: 0,
  };
  if (!req) return defaults;
  const initial = { ...defaults, checkpointTB: req.checkpointTB, writers: req.concurrentJobs, copies: req.replicas,
    windowS: req.checkpointWindowS, datasetGBps: req.readGBpsPerJob * req.concurrentJobs,
    datasetTB: req.datasetTB, retained: req.retainedCheckpoints };
  return validStorageScenario(initial) ? initial : defaults;
}

const finite = (n: unknown, min = 0, max = 1e12): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
export function validStorageScenario(value: unknown): value is StorageScenario {
  if (!value || typeof value !== 'object') return false;
  const s = value as StorageScenario;
  return storageBackends.includes(s.backend) && rdmaFileSystems.includes(s.filesystem)
    && ['auto', 'storage', 'frontend'].includes(s.accessFabric)
    && cacheTiers.includes(s.cacheTier) && ['scaleOut', 'shared'].includes(s.pdRoute)
    && ['new', 'prefillRestore', 'full'].includes(s.pdPayload)
    && typeof s.rdmaConfirmed === 'boolean' && typeof s.gdsConfirmed === 'boolean'
    && typeof s.extraRackId === 'string' && s.extraRackId.length > 0 && s.extraRackId.length <= 256
    && [s.checkpointTB, s.datasetGBps, s.datasetTB, s.retentionS, s.warmCacheGB, s.dmaPerHostGBps, s.stagingPerHostGBps,
      s.remoteRamGBps, s.cacheRamGB, s.objectOps].every(n => finite(n))
    && [s.writers, s.readers, s.extraRacks, s.copies, s.retained].every(n => Number.isSafeInteger(n) && finite(n, 0, 1e6))
    && s.copies >= 1 && s.retained >= 1 && finite(s.windowS) && s.windowS >= 0.001
    && [s.objectMB, s.kvObjectMB].every(n => finite(n, 0.001)) && finite(s.spillPct, 0, 100)
    && (s.activeHosts === null || (Number.isSafeInteger(s.activeHosts) && finite(s.activeHosts, 0, 1e6)))
    && (s.readLatencyMs === undefined || finite(s.readLatencyMs))
    && (s.writeLatencyMs === undefined || finite(s.writeLatencyMs))
    && (s.blockingSpillPct === undefined || finite(s.blockingSpillPct, 0, 100))
    && (s.restorePct === null || finite(s.restorePct, 0, 100))
    && [s.fabricCapGBps, s.storageGpuGBps, s.readPerServerGBps, s.writePerServerGBps].every(n => n === null || finite(n));
}

const supportsRdma = (tech: FabricTech) => /^(ib-|roce-|spectrumx-)/.test(tech);
const nodesInRack = (item: CatalogItem) => Math.max(1, item.compute?.nodesPerRack ?? 1);
export function storageScenarioHall(project: Project, hall: Hall, nodes: readonly ComputeNode[],
  network: Pick<NetworkAnalysis, 'cableRuns'>,
  { activeHosts, accessFabric }: Pick<StorageScenario, 'activeHosts' | 'accessFabric'> = { activeHosts: null, accessFabric: 'auto' },
  library?: CatalogLibrary) {
  const catalog = resolveCatalog(project, library);
  const eligible = nodes.filter(node => node.hallId === hall.id);
  const clients = activeHosts === null ? eligible : eligible.slice(0, activeHosts);
  const racks = new Map(project.equipment.filter(e => e.hallId === hall.id).map(e => [e.id, e]));
  const clientItems = [...new Set(clients.map(node => node.rackCatalogId))].flatMap(id => catalog.items.get(id) ?? []);
  const dedicated = project.network.storage.enabled && clientItems.length > 0 && clientItems.every(i => (i.compute?.storagePorts ?? 0) > 0);
  const fabric = accessFabric === 'auto' ? (dedicated ? 'storage' : 'frontend') : accessFabric;
  const net = project.network[fabric];
  const storageWires = new Map<string, number>(), peerWires = new Map<string, number>();
  for (const run of network.cableRuns) {
    const cable = catalog.cables.get(run.cableTypeId);
    // the engine flags a run that no cable type reaches under the cabling policy; the reach comparison also covers a run that
    // carries no flag (an analysis computed before the flag existed)
    const outOfReach = run.unreachable === true || (cable !== undefined && run.lengthM > cable.maxReachM);
    if ((run.tier !== 'endpoint-leaf' && run.tier !== 'direct') || outOfReach
      || !racks.has(run.fromId) || !racks.has(run.toId)) continue;
    const map = run.fabricKey === fabric ? storageWires : run.fabricKey === 'scale-out' ? peerWires : undefined;
    if (!map) continue;
    const gbps = run.count * (run.speedGbps ?? 0) / 8;
    const ends = run.fromId === run.toId ? [run.fromId] : [run.fromId, run.toId];
    for (const id of ends) map.set(id, (map.get(id) ?? 0) + gbps);
  }
  let clientGBps = 0, scaleOutGBps = 0;
  let peerRdma = true;
  for (const node of clients) {
    const item = catalog.items.get(node.rackCatalogId);
    if (!item?.compute) continue;
    const ports = storagePorts(item, fabric);
    const rackShare = node.gpus / Math.max(1, item.compute.gpus);
    clientGBps += Math.min(ports.count * ports.rate / 8, storageWires.get(node.rackId) ?? 0) * rackShare;
    const su = racks.get(node.rackId)?.meta?.suFabricId;
    const so = hall.installedSuFabrics?.find(group => group.id === su)?.scaleOut ?? project.network.scaleOut;
    const rackPeer = item.compute.gpus * item.compute.scaleOutPortsPerGpu * item.compute.scaleOutPortGbps / 8;
    scaleOutGBps += Math.min(rackPeer, peerWires.get(node.rackId) ?? 0) * rackShare / Math.max(1, so.oversubscription);
    peerRdma &&= supportsRdma(so.fabric);
  }
  const targets = [...racks.values()].flatMap(e => {
    const item = catalog.items.get(e.catalogId);
    return item?.storage ? [{ item, wiredGBps: storageWires.get(e.id) ?? 0 }] : [];
  });
  return {
    fabric, fabricTech: net.fabric, eligibleHosts: eligible.length, clientHosts: clients.length,
    clientGpus: clients.reduce((sum, node) => sum + node.gpus, 0), clientGBps: net.enabled ? clientGBps : 0,
    fabricGBps: net.enabled ? clientGBps / Math.max(1, net.oversubscription) : 0,
    // A balanced inter-server P/D pair needs distinct senders and receivers.
    peerGBps: clients.length > 0 ? scaleOutGBps * Math.floor(clients.length / 2) / clients.length : 0,
    peerRdma, sharedRdma: supportsRdma(net.fabric), nvidia: clients.length > 0 && clients.every(n => n.vendor === 'nvidia'),
    targets, options: [...catalog.items.values()].filter(item => !!item.storage),
  };
}
export type StorageScenarioHall = ReturnType<typeof storageScenarioHall>;

export const storageStages = ['clientTx', 'clientRx', 'fabricTx', 'fabricRx', 'serverTx', 'serverRx', 'media',
  'rackRead', 'rackWrite', 'targetRead', 'targetWrite', 'gpuDma', 'hostStage', 'peer', 'sharedPeer', 'remoteRam', 'gateway', 'storageGpu'] as const;
export type StorageStage = typeof storageStages[number];
type StageRates = Record<StorageStage, number>;
type FlowId = 'dataset' | 'checkpointWrite' | 'checkpointRead' | 'pd' | 'spill' | 'restore';
type RouteIssue = 'clients' | 'peerHosts' | 'rdma' | 'gds' | 'cacheRam' | 'missingRack';
interface Transfer {
  id: FlowId;
  demand: number;
  delivered: number;
  path: StorageStage[];
  limits: StorageStage[];
  opsPerGB?: number;
  issue?: RouteIssue;
  seconds?: number | null;
}

const stageCost = (f: Transfer, k: StorageStage) => k === 'gateway' ? (f.opsPerGB ?? 0) : 1;

/** Proportional (weighted max-min) progress. A saturated resource freezes only its own flows. */
function allocate(flows: Transfer[], capacity: StageRates, paced = true) {
  const used = Object.fromEntries(storageStages.map(k => [k, 0])) as StageRates;
  let active = flows.filter(f => !f.issue && f.demand > 0);
  while (active.length) {
    const load = Object.fromEntries(storageStages.map(k => [k, 0])) as StageRates;
    for (const f of active) for (const k of f.path) load[k] += f.demand * stageCost(f, k);
    let share = paced ? Math.min(...active.map(f => 1 - f.delivered / f.demand)) : Infinity;
    for (const k of storageStages) if (load[k] > 0) share = Math.min(share, Math.max(0, capacity[k] - used[k]) / load[k]);
    for (const f of active) {
      f.delivered += f.demand * share;
      for (const k of f.path) used[k] += f.demand * share * stageCost(f, k);
    }
    const saturated = (k: StorageStage) => capacity[k] - used[k] <= Math.max(1e-12, capacity[k] * 1e-10);
    active = active.filter(f => {
      if (paced && f.delivered >= f.demand * (1 - 1e-10)) return false;
      f.limits = [...new Set(f.path.filter(saturated))];
      return !f.limits.length;
    });
  }
  return used;
}

/** Finish the two finite bursts while streaming traffic keeps its concurrent allocation. */
function checkpointTimes(flows: Transfer[], capacity: StageRates, windowS: number) {
  const free = { ...capacity };
  const remaining = new Map<Transfer, number>();
  for (const f of flows) {
    if (f.id === 'checkpointWrite' || f.id === 'checkpointRead') {
      f.seconds = null;
      if (!f.issue) remaining.set(f, f.demand * windowS);
    } else {
      for (const k of f.path) free[k] = Math.max(0, free[k] - f.delivered * stageCost(f, k));
    }
  }
  let elapsed = 0;
  while (remaining.size) {
    const entries = [...remaining.keys()];
    const bursts = entries.map(f => ({ ...f, delivered: 0, limits: [] as StorageStage[] }));
    allocate(bursts, free, false);
    const times = bursts.map((b, i) => b.delivered > 0 ? remaining.get(entries[i])! / b.delivered : Infinity);
    const step = Math.min(...times);
    if (!Number.isFinite(step)) break;
    elapsed += step;
    entries.forEach((f, i) => {
      if (times[i] <= step * (1 + 1e-10)) {
        f.seconds = elapsed;
        remaining.delete(f);
      } else remaining.set(f, remaining.get(f)! - step * bursts[i].delivered);
    });
  }
}

/** Steady simultaneous traffic across one hall. Bandwidth and capacity use decimal GB/TB. */
export function evaluateStorageScenario(hall: StorageScenarioHall, workload: WorkloadBlueprint, s: StorageScenario, extraRacks = s.extraRacks) {
  if (!validStorageScenario(s) || !Number.isSafeInteger(extraRacks) || !finite(extraRacks, 0, 1e6)) throw new Error('storage-scenario-input');
  const extra = hall.options.find(item => item.id === s.extraRackId);
  let nodes = 0, reachableNodes = 0, usableTB = 0, media = 0, serverNic = 0, paired = 0;
  const countTarget = (item: CatalogItem, count: number, wiredGBps: number) => {
    const ports = storagePorts(item, hall.fabric);
    const nic = Math.min(ports.count * ports.rate / 8, wiredGBps);
    nodes += count * nodesInRack(item);
    if (nic > 0 && hall.clientGBps > 0) {
      usableTB += count * item.storage!.usableTB;
      reachableNodes += count * nodesInRack(item);
    }
    if (nic > 0) media += count * item.storage!.throughputGBps;
    serverNic += count * nic;
    paired += count * Math.min(item.storage!.throughputGBps, nic);
  };
  for (const { item, wiredGBps } of hall.targets) countTarget(item, 1, wiredGBps);
  if (extra) countTarget(extra, extraRacks, Infinity);
  const missingRack = extraRacks > 0 && !extra;
  const fabric = Math.min(hall.fabricGBps, s.fabricCapGBps ?? Infinity);
  const capacity: StageRates = {
    clientTx: hall.clientGBps, clientRx: hall.clientGBps, fabricTx: fabric, fabricRx: fabric,
    serverTx: serverNic, serverRx: serverNic, media, rackRead: paired, rackWrite: paired,
    targetRead: reachableNodes * (s.readPerServerGBps ?? 0), targetWrite: reachableNodes * (s.writePerServerGBps ?? 0),
    gpuDma: hall.clientHosts * s.dmaPerHostGBps, hostStage: hall.clientHosts * s.stagingPerHostGBps,
    peer: hall.peerGBps, sharedPeer: hall.clientGBps * Math.floor(hall.clientHosts / 2) / Math.max(1, hall.clientHosts),
    remoteRam: s.remoteRamGBps, gateway: s.objectOps,
    storageGpu: reachableNodes * (s.storageGpuGBps ?? 0),
  };
  const flows: Transfer[] = [];
  const rdma = hall.sharedRdma || s.rdmaConfirmed;
  const add = (id: FlowId, demand: number, path: StorageStage[], issue?: RouteIssue, opsPerGB?: number) => {
    if (demand > 0) flows.push({ id, demand, path, delivered: 0, limits: [], opsPerGB, issue: hall.clientHosts ? issue : 'clients' });
  };
  const fabricPath = (read: boolean): StorageStage[] => read ? ['clientRx', 'fabricRx'] : ['clientTx', 'fabricTx'];
  const storageFlow = (id: FlowId, rate: number, read: boolean) => {
    const path: StorageStage[] = ['gpuDma', ...fabricPath(read), read ? 'serverTx' : 'serverRx', 'media'];
    if (paired < Math.min(media, serverNic)) path.push(read ? 'rackRead' : 'rackWrite');
    if ((read ? s.readPerServerGBps : s.writePerServerGBps) !== null) path.push(read ? 'targetRead' : 'targetWrite');
    if (s.storageGpuGBps !== null) path.push('storageGpu');
    if (s.backend !== 'gds') path.push('hostStage');
    if (s.backend === 'object') path.push('gateway');
    const issue = missingRack ? 'missingRack' : s.backend === 'gds' && (!hall.nvidia || !s.gdsConfirmed) ? 'gds'
      : s.backend !== 'object' && !rdma ? 'rdma' : undefined;
    const objectMB = id === 'spill' || id === 'restore' ? s.kvObjectMB : s.objectMB;
    add(id, rate, path, issue, s.backend === 'object' ? 1000 / objectMB : undefined);
  };
  const writeGB = s.checkpointTB * 1000 * s.writers * s.copies;
  const readGB = s.checkpointTB * 1000 * s.readers;
  storageFlow('dataset', s.datasetGBps, true);
  storageFlow('checkpointWrite', writeGB / s.windowS, false);
  storageFlow('checkpointRead', readGB / s.windowS, true);

  const inference = workload.inference;
  let spillGBps = 0, restoreGBps = 0, kvGB = 0;
  if (inference) {
    const prompt = inferencePromptTokens(inference);
    kvGB = inferenceKvPayload(workload, prompt.input).gb;
    const { restored, fresh, handoff } = storagePromptPlan(prompt, s);
    const perToken = prompt.input > 0 ? kvGB * inference.requestsPerSec / prompt.input : 0;
    if (inference.disaggregated) {
      const shared = s.pdRoute === 'shared';
      const path: StorageStage[] = shared ? ['clientTx', 'fabricTx', 'fabricRx', 'clientRx', 'sharedPeer'] : ['peer'];
      const issue = hall.clientHosts < 2 ? 'peerHosts' : !(shared ? rdma : hall.peerRdma) ? 'rdma' : undefined;
      add('pd', handoff * perToken, ['gpuDma', ...path, 'gpuDma'], issue);
    }
    if (s.cacheTier !== 'off') {
      spillGBps = fresh * perToken * s.spillPct / 100;
      restoreGBps = restored * perToken;
      const cacheFlow = (id: 'spill' | 'restore', rate: number, read: boolean) => {
        if (s.cacheTier === 'storage') storageFlow(id, rate, read);
        else if (s.cacheTier === 'host') add(id, rate, ['gpuDma', 'hostStage'], !s.cacheRamGB ? 'cacheRam' : undefined);
        else add(id, rate, ['gpuDma', ...fabricPath(read), 'remoteRam'], !s.cacheRamGB ? 'cacheRam' : rdma ? undefined : 'rdma');
      };
      cacheFlow('spill', spillGBps, false);
      cacheFlow('restore', restoreGBps, true);
    }
  }
  const used = allocate(flows, capacity);
  checkpointTimes(flows, capacity, s.windowS);
  const stages = storageStages.flatMap(id => {
    const offered = flows.filter(f => !f.issue).reduce((sum, f) => sum + f.demand * f.path.filter(k => k === id).length * stageCost(f, id), 0);
    return offered ? [{ id, offered, delivered: used[id], capacity: capacity[id] }] : [];
  });
  // One request can use one client, not the aggregate bandwidth of every GPU server.
  // Reserve the background traffic first. Concurrent KV requests are bounded separately
  // by storageServingLimit; this is a service-time estimate without queueing.
  // Equivalent M/D/1 per stage. Batch all KV bytes of one request at that stage,
  // reserve background traffic and apportion the wait to each flow. Pipelined
  // stages overlap, so use the slowest stage rather than summing all queues.
  const waits = { restore: 0, spill: 0, pd: 0 };
  const serviceMs = (id: keyof typeof waits, overhead: number) => {
    const f = flows.find(row => row.id === id);
    if (!f || !inference?.requestsPerSec) return 0;
    if (f.issue) return null;
    let seconds = 0, elapsed = 0;
    for (const k of new Set(f.path)) {
      const cost = (flow: Transfer) => flow.path.filter(key => key === k).length * stageCost(flow, k);
      const background = flows.reduce((sum, flow) => sum +
        (['dataset', 'checkpointWrite', 'checkpointRead'].includes(flow.id) ? flow.demand * cost(flow) : 0), 0);
      const single = ['gpuDma', 'hostStage', 'clientTx', 'clientRx'].includes(k)
        ? capacity[k] / hall.clientHosts : capacity[k];
      const available = Math.min(single, capacity[k] - background);
      if (!(available > 0)) return null;
      const service = f.demand / inference.requestsPerSec * cost(f) / available;
      const load = flows.reduce((sum, flow) => sum + (flow.id in waits ? flow.demand * cost(flow) : 0), 0);
      const rho = load / (capacity[k] - background);
      const share = f.demand * cost(f) / inference.requestsPerSec / (capacity[k] - background);
      // Subtracting background traffic can round a saturated stage below 100%.
      // Compare headroom at the scale of the original capacity before dividing.
      const saturated = Number.isFinite(capacity[k]) && capacity[k] - background - load <= 8 * Number.EPSILON * capacity[k];
      const wait = saturated ? Infinity : share * rho / (2 * (1 - rho));
      seconds = Math.max(seconds, service);
      elapsed = Math.max(elapsed, service + wait);
    }
    waits[id] = (elapsed - seconds) * 1000;
    return overhead + seconds * 1000;
  };
  const readMs = serviceMs('restore', s.readLatencyMs ?? 0);
  const writeMs = serviceMs('spill', s.writeLatencyMs ?? 0);
  const sharedMs = s.pdRoute === 'shared' ? serviceMs('pd', 0) : 0;
  const timing = inference && readMs !== null && writeMs !== null && sharedMs !== null ? {
    readMs, writeMs, sharedMs, ttftMs: readMs + sharedMs,
    tpotMs: writeMs * (s.blockingSpillPct ?? 0) / 100 / Math.max(1, inference.outputTokens),
  } : undefined;
  const queue = Number.isFinite(waits.restore + waits.pd + waits.spill) ? {
    readMs: waits.restore, sharedMs: waits.pd, writeMs: waits.spill,
    tpotMs: waits.spill * (s.blockingSpillPct ?? 0) / 100 / Math.max(1, inference?.outputTokens ?? 1),
  } : undefined;
  // Charge the selected hall's entire installed storage fleet, including idle
  // racks. Distribute delivered traffic in proportion to reachable media rate.
  const utilization = media > 0 ? Math.min(1, used.media / media) : 0;
  let storageKW = 0, missingPower = false;
  const charge = (item: CatalogItem, count: number, connected: boolean) => {
    if (!count) return;
    if (!item.power) { missingPower = true; return; }
    const { idleKW, peakKW, nameplateKW } = item.power;
    storageKW += count * (idleKW + (connected ? utilization : 0) * Math.max(0, (peakKW ?? nameplateKW) - idleKW));
  };
  for (const { item, wiredGBps } of hall.targets) charge(item, 1, wiredGBps > 0 && storagePorts(item, hall.fabric).count > 0);
  if (extra) charge(extra, extraRacks, storagePorts(extra, hall.fabric).count > 0);
  const cacheGB = !inference || s.cacheTier === 'off' ? 0
    : Math.max(s.warmCacheGB + spillGBps * s.retentionS, restoreGBps / (inference.requestsPerSec || 1));
  const requiredTB = s.datasetTB + s.checkpointTB * Math.max(s.writers, s.readers) * s.copies * s.retained
    + (s.cacheTier === 'storage' ? cacheGB / 1000 : 0);
  const ramShortGB = s.cacheTier === 'host' || s.cacheTier === 'remoteRam' ? Math.max(0, cacheGB - s.cacheRamGB) : 0;
  const storageShortTB = Math.max(0, requiredTB - usableTB);
  const fits = !missingRack && !storageShortTB && !ramShortGB && flows.every(f => !f.issue && !f.limits.length);
  // Request-path throughput assumes asynchronous spill. Long-run throughput must also drain new KV writes.
  const kvFlows = flows.filter(f => f.id === 'pd' || f.id === 'restore' || f.id === 'spill');
  const requestRate = (includeSpill: boolean) => (hall.clientHosts ? inference?.requestsPerSec ?? 0 : 0) *
    Math.min(1, ...kvFlows.filter(f => includeSpill || f.id !== 'spill').map(f => f.delivered / f.demand));
  const spill = kvFlows.find(f => f.id === 'spill');
  const inferenceIO = inference ? { targetRps: inference.requestsPerSec, requestPathRps: requestRate(false),
    sustainableRps: requestRate(true), spillBacklogGBps: spill ? Math.max(0, spill.demand - spill.delivered) : 0 } : undefined;
  return { flows, stages, timing, queue, storageKW: missingPower ? undefined : storageKW, fits, missingRack, nodes, racks: hall.targets.length + (extra ? extraRacks : 0),
    usableTB, requiredTB, storageShortTB, ramShortGB, cacheGB, kvGB, spillGBps, restoreGBps, inferenceIO };
}

/** Keep dataset and checkpoint traffic fixed while scaling all per-request flows together.
 * A fair share under overload is not a feasible operating point for the background jobs. */
export function storageServingLimit(hall: StorageScenarioHall, workload: WorkloadBlueprint, input: StorageScenario,
  targetRps: number, extraRacks = input.extraRacks) {
  const inference = workload.inference;
  if (!inference || !Number.isFinite(targetRps) || targetRps <= 0) throw new Error('storage-serving-rate');
  const evaluate = (rate: number) => evaluateStorageScenario(hall,
    { ...workload, inference: { ...inference, requestsPerSec: rate } }, input, extraRacks);
  const target = evaluate(targetRps);
  let low = 0, high = targetRps;
  let failed = target;
  if (hall.clientHosts && target.fits) low = high;
  else if (hall.clientHosts && !target.flows.some(flow => flow.issue)) {
    for (let i = 0; i < 42; i++) {
      const mid = (low + high) / 2;
      const trial = evaluate(mid);
      if (trial.fits) low = mid;
      else { high = mid; failed = trial; }
    }
  }
  const issue = !hall.clientHosts ? 'clients' : failed.flows.find(flow => flow.issue)?.issue;
  const limiter = issue ? 'issue.' + issue : failed.missingRack ? 'issue.missingRack' : failed.storageShortTB > 0 || failed.ramShortGB > 0 ? 'cacheCapacity'
    : failed.flows.flatMap(flow => flow.limits).map(stage => 'stage.' + stage)[0];
  return { requestsPerSec: low, outputTokensPerSec: low * inference.outputTokens, limiter };
}
