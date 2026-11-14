import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rackDeviceLayout, rackDevicePortPanel, rackSlotMap, type CatalogItem } from '@aidc/core';
import type { CableVisualKind } from '../cableAppearance.ts';
import { roundedPath } from '../cableGeometry.ts';
import { bevelBox } from './industrialGeometry.ts';

/** Original reference dressing at the real generic panel sockets; not an installed cable schedule. */
export function referenceRackDressing(item: CatalogItem, lookup: (id: string) => CatalogItem | undefined, detailed: boolean) {
  const layout = rackDeviceLayout(item, rackSlotMap(item, undefined, lookup), lookup);
  const jackets = new Map<CableVisualKind, THREE.BufferGeometry[]>(), sleeves: THREE.BufferGeometry[] = [];
  let ports = 0;
  for (const device of layout.devices.filter(d => d.kind === 'server')) {
    const cages = new Set<string>();
    const panel = rackDevicePortPanel(item, device, lookup);
    for (const port of panel.ports) {
      const cage = port.cage ?? port.name;
      if (cages.has(cage)) continue;
      cages.add(cage);
      const role: CableVisualKind = port.role === 'scale-out' ? 'roce' : port.role === 'storage' ? 'storage' : port.role === 'oob' ? 'oob' : 'ethernet';
      const side = port.x < 0 ? -1 : 1, lane = ports % 4;
      const y = device.centerM + port.z, face = -device.frontM, manager = side * (item.dims.w / 2 - .055 + lane * .005);
      const path = roundedPath([
        new THREE.Vector3(port.x, y, face - .026), new THREE.Vector3(port.x, y, face - .080),
        new THREE.Vector3(manager, y + .025, face - .14 - lane * .006),
        new THREE.Vector3(manager, item.dims.h + .10, face - .14 - lane * .006),
        new THREE.Vector3(manager, 2.72, -item.dims.d / 2 - .18),
      ], .035);
      const steps = Math.min(detailed ? 128 : 56, Math.max(20, Math.ceil(path.getLength() / (detailed ? .035 : .09))));
      const radius = port.form === 'rj45' ? .0025 : .0032;
      const tube = new THREE.TubeGeometry(path, steps, radius, detailed ? 8 : 5, false);
      const boot = detailed ? bevelBox(port.widthM * .65, port.heightM * .65, .020, .001) : new THREE.BoxGeometry(port.widthM * .65, port.heightM * .65, .020);
      boot.translate(port.x, y, face - .023);
      const list = jackets.get(role) ?? []; list.push(tube, boot); jackets.set(role, list);
      const metal = detailed ? bevelBox(port.widthM * .82, port.heightM * .8, .020, .0008) : new THREE.BoxGeometry(port.widthM * .82, port.heightM * .8, .020);
      metal.translate(port.x, y, face - .006); sleeves.push(metal);
      ports++;
    }
  }
  const merge = (parts: THREE.BufferGeometry[]) => {
    const prepared = parts.map(g => g.index ? g.toNonIndexed() : g), result = mergeGeometries(prepared, false);
    new Set([...parts,...prepared]).forEach(g => g.dispose());
    if (!result) throw new Error('Reference cable geometry could not be combined');
    return result;
  };
  return { representation: 'generic-representative-port-patching', ports, jackets: [...jackets].map(([role, geometries]) => ({ role, geometry: merge(geometries)! })), sleeves: sleeves.length ? merge(sleeves) : null };
}
