import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  cableViewRows, cduLocalPorts, findCatalogItem, portAddressName, rackDeviceLayout,
  rackDevicePortPanel, rackDeviceSocket, type CablePlanRow, type CatalogItem, type Project, type ProjectAnalysis, type RackDevice,
} from '@aidc/core';
import type { EquipmentModelGroup } from './equipmentModelGroups.ts';
import { equipmentMatrix } from './coords.ts';

const PHASE_COUNT = 8;
const PORT_PHASE_START = PHASE_COUNT * 2;

interface LedPosition {
  x: number;
  y: number;
  z: number;
  size: number;
}

interface StatusLed extends LedPosition {
  service: boolean;
  slot: number;
}

interface PortLed extends LedPosition {
  slot: number;
  ports: string[];
  phaseOffset: number;
}

function connectedSwitchPorts(rows: readonly CablePlanRow[], rackIds: ReadonlySet<string>) {
  const portsByRack = new Map<string, Set<string>>();
  for (const row of rows) {
    if (row.state !== 'active') continue;
    for (const endpoint of [row.fromEndpoint, row.toEndpoint]) {
      if (!rackIds.has(endpoint.equipmentId)) continue;
      const unit = /^U(\d+):/.exec(endpoint.port)?.[1];
      const name = portAddressName(endpoint.port);
      if (!unit || !/^(?:P\d+|UP\d+|mgmt0)$/.test(name)) continue;
      const address = `U${unit}:${name}`;
      const addresses = portsByRack.get(endpoint.equipmentId);
      if (addresses) addresses.add(address);
      else portsByRack.set(endpoint.equipmentId, new Set([address]));
    }
  }
  return portsByRack;
}

function switchPortLeds(item: CatalogItem, devices: readonly RackDevice[]): PortLed[] {
  const leds: PortLed[] = [];
  for (const device of devices) {
    const { slot } = device;
    if (device.kind !== 'network' || slot.category === 'patch-panel') continue;
    const cages = new Map<string, PortLed>();
    for (const port of rackDevicePortPanel(item, device, findCatalogItem).ports) {
      const key = port.cage ?? port.name;
      const address = `U${slot.uStart}:${port.name}`;
      const existing = cages.get(key);
      if (existing) {
        existing.ports.push(address);
        continue;
      }
      const socket = rackDeviceSocket(device, port);
      const size = port.indicator ? .0018 : Math.min(.0024, port.heightM * .17);
      // Mark the bezel just above each cage, constrained to the face's vertical bounds.
      const y = Math.min(socket.z + port.heightM / 2 + size * .55, device.baseM + device.heightM - .004);
      cages.set(key, {
        x: port.indicator?.x ?? socket.x - port.widthM * .31,
        y: port.indicator ? device.centerM + port.indicator.z : y, z: -socket.y + (port.face === 'rear' ? .003 : -.003),
        size, slot: slot.uStart, ports: [address], phaseOffset: cages.size,
      });
    }
    leds.push(...cages.values());
  }
  return leds;
}
const LED_CORNERS = [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]];
const ACTIVE_CATEGORIES = new Set([
  'cdu', 'crah', 'fan-wall', 'rpp', 'busway-tapoff', 'ups', 'battery',
  'transformer', 'generator', 'switchgear', 'chiller', 'dry-cooler', 'cooling-tower',
]);

function phaseFor(id: string, slot: number) {
  let hash = 2166136261 ^ slot;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return (hash >>> 0) % PHASE_COUNT;
}

function ledPositions(group: EquipmentModelGroup, devices?: readonly RackDevice[]): StatusLed[] {
  const { item, reference } = group;
  const { w, h, d } = item.dims;
  if (devices) {
    return devices.flatMap(device => {
      const { slot, kind, widthM, baseM, heightM, frontM } = device;
      const inRackCdu = slot.catalogId && findCatalogItem(slot.catalogId)?.meta?.rackVisual === 'in-rack-cdu';
      if (slot.category === 'patch-panel' || kind === 'passive' && !inRackCdu) return [];
      if (kind === 'network' && slot.ports && !reference) return [];
      if (reference?.glb === 'nvidia_dgx_gb300_simready.glb') {
        // The trays sit well behind the cabinet door plane. Mount a small status lens
        // beside the outer NIC instead of projecting a full-height strip over the rack.
        if (slot.category !== 'compute-tray') return [];
        const nic = rackDevicePortPanel(item, device, findCatalogItem).ports.find(p => p.role === 'scale-out');
        if (!nic) return [];
        const mouth = rackDeviceSocket(device, nic);
        return [{x:mouth.x+nic.widthM/2+.004, y:mouth.z, z:-mouth.y-.018, size:.003, service:false, slot:slot.uStart*5}];
      }
      if (!reference && (kind === 'storage'||kind === 'server') && heightM<=.100
        && rackDevicePortPanel(item,device,findCatalogItem).chassis==='compact-host/1') {
        // Align with the top lens of the compact host control strip.
        return [{x:-widthM/2+.023,y:device.centerM+.007,z:-frontM-.011,size:.0025,service:false,slot:slot.uStart*5}];
      }
      const dgxB300 = item.id.startsWith('nvidia-dgx-b300-') && kind === 'server';
      const z = reference ? -d / 2 - .006 : -frontM - (dgxB300 ? .028 : .019);
      const y = baseM + heightM * (dgxB300 ? .11 : .27);
      const offset = reference && kind === 'server' ? -.24 : -.39;
      const size = Math.min(.009, heightM * .16);
      return [{
        x: widthM * offset, y, z, size, service: kind === 'power' || !!inRackCdu, slot: slot.uStart * 5,
      }];
    });
  }
  // The compact hall uses the cabinet mesh, so its marker sits on the cabinet face.
  const installedRack = item.category.endsWith('-rack') && (item.compute || item.storage || ['cpu-rack','network-rack','mgmt-rack'].includes(item.category));
  if (!ACTIVE_CATEGORIES.has(item.category) && !installedRack) return [];
  const cduPorts = item.category === 'cdu' && item.cdu?.pipeConnections
    ? cduLocalPorts(item.dims, item.cdu.pipeConnections) : [];
  const cabinetHeight = Math.min(h, ...cduPorts.map(port => port.base.z));
  return [{
    x: -w * .37,
    y: item.category === 'cdu' ? cabinetHeight * .64 : h * .76,
    z: -d / 2 - .009,
    size: Math.min(.013, w * .045, h * .12),
    service: !installedRack,
    slot: 0,
  }];
}

function buildLedBatches(groups: readonly EquipmentModelGroup[], compact: boolean, connected: ReadonlyMap<string, Set<string>>) {
  const vertices = Array.from({ length: PHASE_COUNT * 3 }, () => [] as number[]);
  const matrix = new THREE.Matrix4();
  const corner = new THREE.Vector3();
  const addLed = ({ x, y, z, size }: LedPosition, phase: number) => {
    const batch = vertices[phase];
    for (const [dx, dy] of LED_CORNERS) {
      corner.set(x + dx * size * .5, y + dy * size * .5, z).applyMatrix4(matrix);
      batch.push(corner.x, corner.y, corner.z);
    }
  };
  for (const group of groups) {
    const devices = !compact && group.rackMap
      ? rackDeviceLayout(group.item, group.rackMap, findCatalogItem).devices : undefined;
    const portLeds = devices && !group.reference && group.instances.some(equipment => connected.has(equipment.id))
      ? switchPortLeds(group.item, devices) : [];
    const positions = ledPositions(group, devices);
    for (const equipment of group.instances) {
      equipmentMatrix(equipment.position.x, equipment.position.y, equipment.rotationDeg, equipment.elevation, matrix);
      for (const led of positions) addLed(led, phaseFor(equipment.id, led.slot) + (led.service ? PHASE_COUNT : 0));
      const ports = connected.get(equipment.id);
      if (!ports) continue;
      for (const led of portLeds) {
        if (led.ports.some(address => ports.has(address))) {
          const phase = (phaseFor(equipment.id, led.slot) + led.phaseOffset) % PHASE_COUNT;
          addLed(led, PORT_PHASE_START + phase);
        }
      }
    }
  }
  return vertices.flatMap((positions, phase) => {
    if (!positions.length) return [];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      name: `aidc-equipment-status-led-${phase}`,
      color: '#173423', emissive: '#68eda4', emissiveIntensity: .85, roughness: .44,
      metalness: 0, side: THREE.DoubleSide, toneMapped: false,
    });
    return [{ phase, geometry, material }];
  });
}

/** One mesh per timing group, with no point lights and no per-device frame updates. */
export function EquipmentStatusLeds({ groups, compact, animate, project, analysis }: {
  groups: readonly EquipmentModelGroup[]; compact: boolean; animate: boolean;
  project: Project; analysis?: ProjectAnalysis | null;
}) {
  const connected = useMemo(() => {
    const rackIds = new Set<string>();
    if (!compact && analysis) {
      for (const { instances, rackMap, reference } of groups) {
        if (!reference && rackMap?.slots.some(slot => slot.ports && slot.category !== 'patch-panel')) {
          for (const instance of instances) rackIds.add(instance.id);
        }
      }
    }
    return connectedSwitchPorts(analysis && rackIds.size ? cableViewRows(project, analysis) : [], rackIds);
  }, [analysis, compact, groups, project]);
  const batches = useMemo(() => buildLedBatches(groups, compact, connected), [groups, compact, connected]);
  const lastStep = useRef(-1);
  useEffect(() => () => batches.forEach(batch => { batch.geometry.dispose(); batch.material.dispose(); }), [batches]);
  useLayoutEffect(() => {
    lastStep.current = -1;
    if (!animate) for (const { material } of batches) material.emissiveIntensity = .85;
  }, [animate, batches]);
  useFrame(({ clock }) => {
    if (!animate) return;
    const step = Math.floor(clock.elapsedTime * 20);
    if (step === lastStep.current) return;
    lastStep.current = step;
    for (const { material, phase } of batches) {
      const isPort = phase >= PORT_PHASE_START;
      const period = isPort ? .8 : phase < PHASE_COUNT ? 1.75 : 3.2;
      const t = (step / (20 * period) + (phase % PHASE_COUNT) / PHASE_COUNT) % 1;
      material.emissiveIntensity = (isPort ? .28 : .09) + 1.75 * (1 - THREE.MathUtils.smoothstep(t, .14, .29));
    }
  });
  return <group name="equipment-status-leds">{batches.map(batch =>
    <mesh key={batch.phase} geometry={batch.geometry} material={batch.material} raycast={() => null} />
  )}</group>;
}
