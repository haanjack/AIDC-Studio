import * as THREE from 'three';
import {
  cableViewRows, cduPipeOwner, cduWorldPorts, connectsCduPort, findCatalogItem, pipeOdM,
  portAddressName, rackDeviceLayout, rackDevicePortPanel, rackDeviceSocket, rackEndpointUnit, rackSlotMap,
  type CableEndpoint, type CablePlanRow, type CatalogItem, type CduPort, type DeviceFacePort,
  type EnergyResult, type EquipmentInstance, type HydraulicResult, type PipeRun,
  type Project, type ProjectAnalysis, type RackDevice, type RackSlotMap,
} from '@aidc/core';
import { equipmentMatrix, planToThree } from './coords.ts';

export interface RackSocket {
  key: string;
  device: RackDevice;
  lanes: DeviceFacePort[];
  center: THREE.Vector3;
  rear: boolean;
}

/** One pick target per physical cage, including the lanes of twin-port modules. */
export function rackSockets(item: CatalogItem, map: RackSlotMap) {
  const sockets = new Map<string, RackSocket>();
  for (const device of rackDeviceLayout(item, map, findCatalogItem).devices) {
    for (const port of rackDevicePortPanel(item, device, findCatalogItem).ports) {
      const key = JSON.stringify([device.slot.uStart, port.cage ?? port.name]);
      const socket = sockets.get(key);
      if (socket) {
        socket.lanes.push(port);
        continue;
      }
      const { x, y, z } = rackDeviceSocket(device, port);
      sockets.set(key, { key, device, lanes: [port], center: planToThree(x, y, z), rear: port.face === 'rear' });
    }
  }
  return [...sockets.values()];
}

export function rackInspection(rack: EquipmentInstance, item: CatalogItem, analysis?: ProjectAnalysis | null) {
  const load = analysis?.network.rackLoads?.find(l => l.rackId === rack.id);
  const map = rackSlotMap(item, load?.switches, findCatalogItem, { ruCapacity: load?.ruCapacity });
  return { map, sockets: rackSockets(item, map) };
}

/** Intersect only the clicked rack's front or rear socket plane. The cabinet pick box sits
 * several cm in front of the face, so its hit coordinates alone fail at oblique angles. */
export function hitRackSocket(ray: THREE.Ray, rack: EquipmentInstance, sockets: RackSocket[]) {
  const transform = equipmentMatrix(rack.position.x, rack.position.y, rack.rotationDeg, rack.elevation);
  const local = ray.clone().applyMatrix4(transform.invert());
  if (Math.abs(local.direction.z) < .15) return;
  let best: RackSocket | undefined;
  let score = Infinity;
  for (const socket of sockets) {
    if (socket.rear !== (local.direction.z < 0)) continue;
    const distance = (socket.center.z - local.origin.z) / local.direction.z;
    if (distance <= 0) continue;
    const port = socket.lanes[0];
    const dx = (local.origin.x + distance * local.direction.x - socket.center.x) / (port.widthM / 2 + .002);
    const dy = (local.origin.y + distance * local.direction.y - socket.center.y) / (port.heightM / 2 + .002);
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1 || dx * dx + dy * dy >= score) continue;
    best = socket;
    score = dx * dx + dy * dy;
  }
  return best;
}

export interface SocketLink { row: CablePlanRow; local: CableEndpoint; peer: CableEndpoint }
export function rackLinks(project: Project, analysis: ProjectAnalysis, rackId: string, map: RackSlotMap) {
  return linksForRack(cableViewRows(project,analysis),rackId,map);
}

export function linksForRack(rows: CablePlanRow[], rackId: string, map: RackSlotMap) {
  const links = new Map<string, SocketLink[]>();
  const record = (row: CablePlanRow, local: CableEndpoint, peer: CableEndpoint) => {
    if (local.equipmentId !== rackId) return;
    const unit = rackEndpointUnit(map, local.port);
    if (unit === undefined) return;
    const slot = map.slots.find(s => unit >= s.uStart && unit <= s.uEnd);
    if (!slot) return;
    const key = slot.uStart + ':' + portAddressName(local.port);
    const entries = links.get(key) ?? [];
    entries.push({ row, local, peer });
    links.set(key, entries);
  };
  for (const row of rows) {
    if (row.state !== 'active') continue;
    record(row, row.fromEndpoint, row.toEndpoint);
    record(row, row.toEndpoint, row.fromEndpoint);
  }
  return links;
}

export interface CduSocket {
  key: string;
  equipmentId: string;
  port: CduPort;
  center: THREE.Vector3;
  radius: number;
  pipes: PipeRun[];
  hose?: PipeRun;
}

/** Some SimReady flanges are recessed below the top of the cabinet's selection box. */
export function hitCduSocket(ray: THREE.Ray, equipmentId: string, sockets: CduSocket[]) {
  const hit = new THREE.Vector3();
  const sphere = new THREE.Sphere();
  let distance = Infinity;
  let best: CduSocket | undefined;
  for (const socket of sockets) {
    if (socket.equipmentId !== equipmentId || ray.origin.y < socket.center.y - .12) continue;
    if (!ray.intersectSphere(sphere.set(socket.center, socket.radius * 1.32), hit)) continue;
    const d = ray.origin.distanceToSquared(hit);
    if (d < distance) { distance = d; best = socket; }
  }
  return best;
}

export function cduSockets(items: EquipmentInstance[], runs: PipeRun[]) {
  const byOwner = new Map<string, PipeRun[]>();
  for (const run of runs) {
    const id = cduPipeOwner(run);
    if (!id) continue;
    const list = byOwner.get(id) ?? [];
    list.push(run);
    byOwner.set(id, list);
  }
  const sockets: CduSocket[] = [];
  for (const equipment of items) {
    const item = findCatalogItem(equipment.catalogId);
    if (item?.category !== 'cdu') continue;
    const ports = cduWorldPorts(equipment, item.dims, item.cdu?.pipeConnections);
    const owned = byOwner.get(equipment.id) ?? [];
    for (const port of ports) {
      const pipes = owned.filter(run => connectsCduPort(run, port));
      const hoses = pipes.filter(p => p.cduPort && p.points.length);
      if (hoses.length) {
        for (const hose of hoses) {
          const { x, y, z } = hose.points[0];
          sockets.push({ key: hose.id, equipmentId: equipment.id, port, center: planToThree(x, y, z),
            radius: pipeOdM(hose.dnMM) / 2, pipes: [hose], hose });
        }
      } else {
        const { x, y, z } = port.tip;
        sockets.push({ key: port.id, equipmentId: equipment.id, port, center: planToThree(x, y, z), radius: port.radiusM, pipes });
      }
    }
  }
  return sockets;
}

/** A shared riser can be described by overlapping runs. Use the pump's solved flow
 * once at the flange, or the individual branch flow at a dedicated hose. */
export function cduReading(socket: CduSocket, hallId: string, hydraulic?: HydraulicResult | null, energy?: EnergyResult | null) {
  const { port, equipmentId, hose } = socket;
  if (port.circuit === 'fws') {
    const circuit = energy?.circuits.find(c => c.kind === 'fws' && c.hallId === hallId &&
      c.branches.some(branch => branch.equipmentId === equipmentId));
    const branch = circuit?.branches.find(b => b.equipmentId === equipmentId);
    const edge = circuit?.graph.edges.find(e => e.id === equipmentId + ':' + port.direction);
    return {
      converged: circuit?.solution.converged,
      flow: circuit?.solution.converged ? branch?.flowLpm : undefined,
      equivalent: edge && { id: edge.id, dnMM: edge.dnMM, lengthM: edge.lengthM },
    };
  }
  const study = hydraulic?.hallId === hallId ? hydraulic : undefined;
  const pump = study?.pumps.find(p => p.equipmentId === equipmentId);
  const branch = hose && study?.pipes.find(p => p.runId === hose.id && p.system === port.id);
  const flow = hose ? branch?.flowLpm : pump?.flowLpm;
  return {
    converged: study?.converged,
    flow: study?.converged && socket.pipes.length ? flow : undefined,
    offline: pump?.offline,
    equivalent: undefined,
  };
}
