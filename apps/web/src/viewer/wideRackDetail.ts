import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { findRackModel, type DeviceFacePort, type Dims, type RackDevice } from '@aidc/core';
import { bevelBox, metricSurfaceUV } from './assets/industrialGeometry.ts';
import { industrialMaterial } from './assets/surfaceMaps.ts';
import type { EquipmentModel, ModelPart } from './models.ts';

const orw = findRackModel('rack-orw')!;
const rackPitchM = orw.formFactor!.unitPitchMm! / 1000;
const mountingHeightM = orw.rackUnits * rackPitchM;

/** Open Rack Wide frame, with geometric forklift openings and optional equipment enclosure. */
export function wideRackFrame(dims: Dims, detailed: boolean, enclosed = false): EquipmentModel {
  // Work in the published reference dimensions. Custom copies can scale the
  // complete frame without turning small rails, cutouts or feet inside out.
  const { w, d, h } = orw.dims;
  const deck = .15, canopy = .043, uprightHeight = h - deck - canopy;
  const innerWidth = enclosed ? w - .09 : 1.09444;
  const uprightWidth = (w - innerWidth) / 2;
  const batches = new Map<string, { color: string; metalness: number; geometries: THREE.BufferGeometry[] }>();
  const add = (key: string, color: string, geometry: THREE.BufferGeometry, metalness = .37) => {
    const batch = batches.get(key) ?? { color, metalness, geometries: [] };
    batch.geometries.push(geometry);
    batches.set(key, batch);
  };
  const box = (key: string, color: string, width: number, height: number, depth: number, x: number, y: number, z: number) => {
    const geometry = detailed ? bevelBox(width, height, depth, .0015) : new THREE.BoxGeometry(width, height, depth);
    add(key, color, geometry.translate(x, y, z));
  };
  const frame = enclosed ? '#3b4248' : '#7a8287';
  box('base-deck', frame, w, .035, d, 0, deck - .0175, 0);
  // Three runners carry the deck and leave two continuous forklift channels.
  for (const x of [-w / 2 + .063, 0, w / 2 - .063]) {
    box('forklift-base', '#333b41', x === 0 ? .115 : .126, deck - .035, d, x, (deck - .035) / 2, 0);
    for (const end of [-1, 1]) box('base-shoes', '#626d74', .14, .007, .11, x, .004, end * (d / 2 - .055));
  }
  for (const side of [-1, 1]) {
    const x = side * (w / 2 - uprightWidth / 2);
    for (const end of [-1, 1]) {
      const z = end * (d / 2 - .026);
      box('outer-uprights', frame, uprightWidth, uprightHeight, .052, x, deck + uprightHeight / 2, z);
      if (detailed) {
        // Mounting flange at the inside edge. Split the co-planar sheet around the
        // aperture so its 48 mm pitch remains readable without a large hole texture.
        const y0 = (h - mountingHeightM) / 2;
        const railX = x - side * (uprightWidth / 2 - .011);
        const railZ = z - end * .033;
        for (const offset of [-.009, .009]) box('mounting-rails', '#a7aeb0', .006, mountingHeightM, .003, railX + offset, y0 + mountingHeightM / 2, railZ);
        for (let unit = 0; unit < orw.rackUnits; unit++) {
          box('mounting-rails', '#a7aeb0', .012, .035, .003, railX, y0 + unit * rackPitchM + .0175, railZ);
        }
      }
    }
    box('top-side-members', frame, .049, canopy, d, x, h - canopy / 2, 0);
    if (enclosed) {
      box('side-skin', '#3e454c', .012, uprightHeight-.014, d-.073, side * (w / 2 - .006), deck + uprightHeight / 2, 0);
      if (detailed) for (const y of [deck + .038, h - canopy - .038]) {
        box('side-panel-seams', '#242b31', .002, .003, d - .09, side * (w / 2 - .001), y, 0);
      }
    } else {
      box('lower-side-members', frame, .046, .054, d - .104, x, deck + .027, 0);
      box('inner-side-uprights', frame, .031, uprightHeight, .076, x, deck + uprightHeight / 2, .10);
      for (const y of [deck+.49,h*.63]) box('side-supports','#637079',.026,.047,d-.104,x,y,0);
      if (detailed) for (const y of [deck+.09,deck+.49,h*.63,h-canopy-.095]) {
        for (const z of [-d/2+.051,.10,d/2-.051]) {
          box('frame-gussets','#899398',.006,.075,.08,x-side*.021,y,z);
          for (const dy of [-.020,.020]) box('frame-fasteners','#45525a',.009,.012,.012,x-side*.025,y+dy,z);
        }
      }
    }
  }
  for (const end of [-1, 1]) box('top-cross-members', frame, w, canopy, .052, 0, h - canopy / 2, end * (d / 2 - .026));
  if (enclosed) box('roof', frame, w - .098, .007, d - .104, 0, h - .0035, 0);
  if (!enclosed) {
    // Rear cross-brace and central guarded DC rail as shown in the Meta frame.
    const railZ = -d/2+.80259, railH = mountingHeightM;
    box('rear-brace','#69747a',w-.07,.038,.025,0,h*.63,d/2-.033);
    box('busbar-rail','#4f5e68',.044,railH,.034,0,deck+railH/2,railZ);
    if (detailed) {
      for (const x of [-.009,.009]) box('busbar-strips','#ad7651',.005,railH-.057,.004,x,deck+railH/2,railZ+.019);
      for (const y of [deck+.1,h*.63,deck+railH-.1]) box('busbar-insulators','#263c49',.066,.032,.060,0,y,railZ);
    }
    for (const y of [deck+.015,h*.63,h-canopy+.004]) {
      box('busbar-supports',frame,.075,.039,d/2-railZ,0,y,(d/2+railZ)/2);
    }
    const neck = h-canopy+.004-(deck+railH);
    box('busbar-supports',frame,.038,neck+.018,.029,0,deck+railH+neck/2,railZ);
  }

  const parts: ModelPart[] = [];
  for (const [component, batch] of batches) {
    const source = batch.geometries.map(g => g.index ? g.toNonIndexed() : g);
    const geometry = mergeGeometries(source, false)!;
    new Set([...source, ...batch.geometries]).forEach(g => g.dispose());
    geometry.scale(dims.w/w,dims.h/h,dims.d/d);
    geometry.userData.component = component;
    if (detailed) metricSurfaceUV(geometry);
    const material = detailed ? industrialMaterial(component==='mounting-rails' ? 'brushed' : 'powder', batch.color, batch.metalness)
      : new THREE.MeshStandardMaterial({ color: batch.color, roughness: .58, metalness: batch.metalness });
    parts.push({ geometry, material, tint: false, castShadow: true });
  }
  return { dims, parts, source: 'procedural', ownsMaterials: true };
}

type FaceBox = (key: string, color: string, w: number, h: number, d: number, x: number, y: number, z: number, metalness?: number) => void;

/** Helios exterior relief around the resolved tray and live port apertures. */
export function heliosFaceRelief(device: RackDevice, ports: readonly DeviceFacePort[], gpusPerNode: number, box: FaceBox) {
  const { slot, widthM: w, centerM: y } = device;
  const z = -device.frontM - .006, h = device.heightM - .006;
  switch (slot.category) {
    case 'compute-tray':
    case 'scaleup-switch-tray': {
      const compute = slot.category === 'compute-tray';
      for (const side of [-1, 1]) {
        const x = side * (w / 2 - .031);
        box('tray-latch', '#a2abb0', .024, h * .72, .013, x, y, z, .72);
        box('tray-latch-grip', '#314550', .012, h * .48, .016, x, y, z - .007, .45);
        box('tray-guide', '#818d95', .038, .003, .012, x, y - h/2 + .003, z, .67);
        box('tray-status', '#368abb', .004, .004, .002, side * (w / 2 - .052), y+h*.31, z - .006, .2);
      }
      if (compute) {
        const nicPorts = ports.filter(port => port.role==='scale-out' && port.face!=='rear').sort((a,b)=>a.x-b.x);
        if (!nicPorts.length) break;
        const portsPerGpu = Math.ceil(nicPorts.length/Math.max(1,gpusPerNode));
        for (let i=0; i<nicPorts.length; i+=portsPerGpu) {
          const bank = nicPorts.slice(i,i+portsPerGpu);
          const left = bank[0].x-bank[0].widthM/2-.003;
          const right = bank.at(-1)!.x+bank.at(-1)!.widthM/2+.003;
          const bottom = Math.min(...bank.map(port=>port.z-port.heightM/2))-.003;
          const top = Math.max(...bank.map(port=>port.z+port.heightM/2))+.003;
          for(const edge of [bottom,top]) box('nic-bank-bezel','#2b3d47',right-left,.003,.007,(left+right)/2,y+edge,z-.002,.52);
          for(const edge of [left,right]) box('nic-bank-bezel','#2b3d47',.003,top-bottom,.007,edge,y+(bottom+top)/2,z-.002,.52);
        }
      } else {
        box('switch-release', '#63717d', .10, .014, .009, w*.28, y, z, .53);
      }
      break;
    }
    case 'power-shelf': {
      const modules = 6, moduleWidth = w / modules;
      for (let i = 0; i < modules; i++) {
        const x = (i - (modules - 1) / 2) * moduleWidth;
        box('psu-trim', '#527382', moduleWidth - .013, h - .008, .009, x, y, z, .55);
        for (const row of [-1, 0, 1]) {
          box('psu-vents', '#15232c', moduleWidth * .77, .004, .002, x, y + row * h*.16, z - .006, .3);
        }
        box('psu-release', '#91a6b1', moduleWidth*.33, .005, .007, x, y-h*.33, z-.006, .7);
        box('psu-status', '#3997bb', .004, .004, .002, x + moduleWidth*.34, y+h*.32, z-.007, .2);
      }
      break;
    }
  }
}

/** Exterior manifold and clamps visible alongside the removable scale-up cartridges. */
export function heliosRearManifolds(dims: Dims, baseM: number, topM: number, box: FaceBox) {
  const { w, d, h } = dims;
  const rear = d / 2 - .113, top = h - .041;
  const tubes: THREE.BufferGeometry[] = [];
  const cylinder = (radius: number, height: number, x: number, y: number) =>
    tubes.push(new THREE.CylinderGeometry(radius,radius,height,16).translate(x,y,rear));
  for (const side of [-1,1]) {
    const x = side*(w/2-.069);
    cylinder(.023,top-baseM,x,(baseM+top)/2);
    for (const y of [baseM+.038,topM+.028,top-.018]) {
      cylinder(.033,.021,x,y);
      box('manifold-mount','#505f66',.050,.028,.052,x+side*.020,y,rear-.018,.55);
    }
    box('manifold-port',side<0?'#287aa2':'#9c5046',.047,.009,.009,x,top-.034,rear+.022,.4);
  }
  const prepared = tubes.map(g => g.toNonIndexed());
  const geometry = metricSurfaceUV(mergeGeometries(prepared,false)!);
  [...prepared,...tubes].forEach(g=>g.dispose());
  geometry.userData.component = 'helios-rear-manifolds';
  return {geometry,material:industrialMaterial('brushed','#88959b',.63),tint:false,castShadow:true};
}
