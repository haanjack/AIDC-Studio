import { finishGb300ReferenceMetal } from './assets/nvidiaMetalFinishes.ts';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {cduLocalPorts,rackSlotMap,rackDeviceLayout,findCatalogItem,type CatalogItem,type RackSlotMap} from '@aidc/core';
import { mechFrontTexture, rackFrontTexture, rackRearTexture, sidePanelTexture, grilleTexture, type RackFaceKind } from './textures.ts';
import { isModelAllowed } from './modelIndex.ts';
import type {RackBlankingLayout} from './rackBlanking.ts';
import type {RackMountingState} from './rackMountingModel.ts';

/**
 * Equipment model = list of parts in LOCAL space:
 * footprint-centered, base at y = 0, width along X, depth along Z, FRONT facing −Z.
 */
export interface ModelPart {
  geometry: THREE.BufferGeometry;
  /** single material or per-group array */
  material: THREE.Material | THREE.Material[];
  /** receives per-instance colour in analytic colour modes */
  tint: boolean;
  castShadow: boolean;
}

export interface EquipmentModel {
  rackBlanking?:RackBlankingLayout;
  rackMounting?:RackMountingState;
  parts: ModelPart[];
  /** Caption plates the model placed; they become geometry once the caption font is loaded (rackLabelText.ts). */
  labels?: RackLabelPlacement[];
  source: 'glb' | 'procedural';
  dims: { w: number; d: number; h: number };
  /** Custom per-model materials are disposed with this model; shared material-cache entries are not. */
  ownsMaterials?: boolean;
  /** Kept by the model cache (modelCache.ts) past whoever shows it: not disposed by them, by the cache when it makes room. */
  shared?: boolean;
}

/** A caption plate: an unsegmented plane whose own vertices carry where it sits and which way it faces. */
export interface RackLabelPlacement {
  text: string;
  plane: THREE.PlaneGeometry;
}

const matCache = new Map<string, THREE.Material>();
function mat<T extends THREE.Material>(key: string, make: () => T): T {
  let m = matCache.get(key) as T | undefined;
  if (!m) {
    m = make();
    matCache.set(key, m);
  }
  return m;
}

/** Neutral material used for analytic colour modes (instance colour shows clearly). */
export function tintMaterial(): THREE.MeshStandardMaterial {
  return mat('tint', () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.05, envMapIntensity: 0.6 }));
}

function rackKind(item: CatalogItem): RackFaceKind {
  switch (item.category) {
    case 'gpu-rack':
      return (item.cooling?.liquidFraction ?? 0) > 0.5 ? 'gpu-liquid' : 'gpu-air';
    case 'storage-rack':
      return 'storage';
    case 'network-rack':
      return 'network';
    case 'mgmt-rack':
      return 'mgmt';
    default:
      return 'cpu';
  }
}

function box(w: number, h: number, d: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

function rackModel(item: CatalogItem,rackMap?:RackSlotMap): EquipmentModel {
  const { w, d, h } = item.dims;
  const kind = rackKind(item);
  const front = rackFrontTexture(kind);
  const rear = rackRearTexture(kind);
  const side = mat('rack-side', () => new THREE.MeshStandardMaterial({ map: sidePanelTexture(false), color: 0x9aa0a6, roughness: 0.5, metalness: 0.55 }));
  const top = mat('rack-top', () => new THREE.MeshStandardMaterial({ color: 0x1c1f23, roughness: 0.6, metalness: 0.5 }));
  const frontMat = mat(`rack-front-${kind}`, () =>
    new THREE.MeshStandardMaterial({ map: front.map, emissiveMap: front.emissive, emissive: 0xffffff, emissiveIntensity: 1.0, roughness: 0.42, metalness: 0.35 }),
  );
  const rearMat = mat(`rack-rear-${kind}`, () =>
    new THREE.MeshStandardMaterial({ map: rear.map, emissiveMap: rear.emissive, emissive: 0xffffff, emissiveIntensity: 0.8, roughness: 0.5, metalness: 0.35 }),
  );
  const plinthH = 0.05;
  // BoxGeometry groups: +x, −x, +y, −y, +z (rear), −z (front)
  const cabinet = box(w - 0.004, h - plinthH, d - 0.01, 0, plinthH + (h - plinthH) / 2, 0);
  const parts: ModelPart[] = [
    { geometry: cabinet, material: [side, side, top, top, rearMat, frontMat], tint: true, castShadow: false },
    {
      geometry: box(w - 0.03, plinthH, d - 0.06, 0, plinthH / 2, 0),
      material: mat('plinth', () => new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.8 })),
      tint: false,
      castShadow: false,
    },
  ];
  // Original low-poly relief: real frame rails and U-map bezels, merged once then instanced for every rack.
  // The visual details are schematic; the catalog footprint and equipment U positions stay authoritative.
  const frameParts:THREE.BufferGeometry[]=[],bezelParts:THREE.BufferGeometry[]=[],deviceParts:THREE.BufferGeometry[]=[];
  for(const z of [-d/2-.012,d/2+.012]) {
    for(const x of [-w/2+.026,w/2-.026])frameParts.push(box(.028,h-.12,.028,x,h/2,z));
    for(const y of [.09,h-.04])frameParts.push(box(w-.04,.028,.028,0,y,z));
    // Door split / hinge relief is actual geometry, including the rear face.
    // Shared merged parts keep this independent of the number of visible rack instances.
    frameParts.push(box(.012,h-.18,.024,0,h/2,z));
    for(const y of [h*.22,h*.78])frameParts.push(box(.035,.06,.035,-w/2+.028,y,z));
  }
  const layout=rackDeviceLayout(item,rackMap??rackSlotMap(item,undefined,findCatalogItem),findCatalogItem);
  for(const module of layout.devices.filter(m=>!['blank','reserved'].includes(m.slot.category))) {
    const y=module.centerM,mh=Math.max(.005,module.heightM-.008);
    deviceParts.push(box(module.widthM,mh,.025,0,y,-d/2-.016));
    bezelParts.push(box(module.widthM,.008,.035,0,y-mh/2,-d/2-.02),box(module.widthM,.008,.035,0,y+mh/2,-d/2-.02));
    for(const x of [-module.widthM/2+.015,module.widthM/2-.015])frameParts.push(box(.022,Math.min(.12,mh*.7),.045,x,y,-d/2-.025));
  }
  parts.push({geometry:mergeGeometries(frameParts),material:mat('rack-relief-frame',()=>new THREE.MeshStandardMaterial({color:0x6c747c,roughness:.4,metalness:.65})),tint:false,castShadow:true});
  frameParts.forEach((g) => g.dispose());
  if(deviceParts.length){parts.push({geometry:mergeGeometries(deviceParts),material:mat('rack-device-body',()=>new THREE.MeshStandardMaterial({color:0x313940,roughness:.65,metalness:.4})),tint:true,castShadow:true});deviceParts.forEach((g) => g.dispose());}
  if(bezelParts.length){parts.push({geometry:mergeGeometries(bezelParts),material:mat('rack-relief-bezel',()=>new THREE.MeshStandardMaterial({color:0x252b31,roughness:.68,metalness:.35})),tint:true,castShadow:true});bezelParts.forEach((g) => g.dispose());}
  // neutral status light bar at the top of the front door (no brand colours; QA neutral leaks)
  const accent = kind === 'network' ? 0xc9ccd0 : kind === 'storage' ? 0x9aa3ad : kind === 'mgmt' ? 0xdfe5e8 : 0x8fbf9a;
  parts.push({
    geometry: box(w * 0.7, 0.012, 0.008, 0, h - 0.07, -d / 2 - 0.004),
    material: mat(`led-${accent}`, () => new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 4, toneMapped: false })),
    tint: false,
    castShadow: false,
  });
  // door handles (front and rear)
  const handle = mat('handle', () => new THREE.MeshStandardMaterial({ color: 0xc9ced4, roughness: 0.25, metalness: 0.9 }));
  const handleParts = [box(0.012, 0.22, 0.025, w / 2 - 0.045, h * 0.52, -d / 2 - 0.012), box(0.012, 0.22, 0.025, -w / 2 + 0.045, h * 0.52, d / 2 + 0.012)];
  parts.push({
    geometry: mergeGeometries(handleParts),
    material: handle,
    tint: false,
    castShadow: false,
  });
  handleParts.forEach((g) => g.dispose());
  if (kind === 'gpu-liquid') {
    // TCS supply/return hoses rising from the rear top to the overhead manifold
    const blue = mat('hose-blue', () => new THREE.MeshStandardMaterial({ color: 0x1e63c8, roughness: 0.35, metalness: 0.2 }));
    const red = mat('hose-red', () => new THREE.MeshStandardMaterial({ color: 0xc62828, roughness: 0.35, metalness: 0.2 }));
    const hose = (x: number) => {
      const g = new THREE.CylinderGeometry(0.028, 0.028, 0.28, 12);
      g.translate(x, h + 0.14, d / 2 - 0.12);
      return g;
    };
    parts.push({ geometry: hose(-0.12), material: blue, tint: false, castShadow: false });
    parts.push({ geometry: hose(0.12), material: red, tint: false, castShadow: false });
  }
  return { parts, source: 'procedural', dims: { w, d, h } };
}

function mechModel(item: CatalogItem): EquipmentModel {
  const { w, d, h } = item.dims;
  const kind = item.category === 'cdu' ? 'cdu' : item.category === 'crah' || item.category === 'fan-wall' ? 'crah' : 'power';
  const aspect = Math.max(0.25, Math.min(4, Number.isFinite(w / h) && w / h > 0 ? w / h : 1));
  const tex = mechFrontTexture(kind, aspect);
  const side = mat('mech-side', () => new THREE.MeshStandardMaterial({ map: sidePanelTexture(true), roughness: 0.45, metalness: 0.2 }));
  const frontMat = mat(`mech-front-${kind}-${aspect.toFixed(2)}`, () =>
    new THREE.MeshStandardMaterial({ map: tex.map, emissiveMap: tex.emissive, emissive: 0xffffff, emissiveIntensity: 1.0, roughness: 0.45, metalness: 0.2 }),
  );
  const top =
    kind === 'crah'
      ? mat(`crah-top-${w.toFixed(2)}x${d.toFixed(2)}`, () => {
          const t = grilleTexture().clone();
          t.repeat.set(Math.max(1, w * 2), Math.max(1, d * 2));
          t.needsUpdate = true;
          return new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, metalness: 0.4 });
        })
      : mat('mech-top', () => new THREE.MeshStandardMaterial({ color: 0xbfc3c7, roughness: 0.5, metalness: 0.3 }));
  const parts: ModelPart[] = [
    {
      geometry: box(w - 0.004, h - 0.04, d - 0.004, 0, 0.04 + (h - 0.04) / 2, 0),
      material: [side, side, top, top, side, frontMat],
      tint: true,
      castShadow: false,
    },
    {
      geometry: box(w - 0.02, 0.04, d - 0.02, 0, 0.02, 0),
      material: mat('mech-plinth', () => new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.8 })),
      tint: false,
      castShadow: false,
    },
  ];
  const relief:THREE.BufferGeometry[]=[];
  for(const x of [-w/2+.045,w/2-.045])relief.push(box(.045,h-.14,.035,x,h/2,-d/2-.018));
  for(const y of [.09,h-.04])relief.push(box(w-.05,.035,.035,0,y,-d/2-.018));
  if(kind==='crah') {
    const slats=Math.min(24,Math.max(8,Math.round(h/.11)));
    for(let i=0;i<slats;i++)relief.push(box(w-.14,.018,.055,0,.16+i*(h-.32)/Math.max(1,slats-1),-d/2-.025));
  } else {
    relief.push(box(.025,h-.18,.025,0,h/2,-d/2-.012));
    for(const x of [-w*.12,w*.12])relief.push(box(.018,.2,.05,x,h*.53,-d/2-.025));
  }
  parts.push({geometry:mergeGeometries(relief),material:mat('mech-relief',()=>new THREE.MeshStandardMaterial({color:0x8f969e,roughness:.5,metalness:.45})),tint:false,castShadow:true});
  relief.forEach((g) => g.dispose());
  if (kind === 'cdu') {
    for(const port of cduLocalPorts(item.dims,item.cdu?.pipeConnections)){
      const height=port.tip.z-port.base.z,g=new THREE.CylinderGeometry(port.radiusM,port.radiusM,height,16);
      g.translate(port.base.x,port.base.z+height/2,-port.base.y);g.userData.cduPort=port;
      parts.push({geometry:g,material:mat(`cdu-${port.id}`,()=>new THREE.MeshStandardMaterial({color:port.circuit==='fws'?'#87939f':port.direction==='supply'?'#216dcc':'#c52f32',roughness:.3,metalness:.4})),tint:false,castShadow:false});
    }
  }
  return { parts, source: 'procedural', dims: { w, d, h } };
}

export function proceduralModel(item: CatalogItem,rackMap?:RackSlotMap): EquipmentModel {
  switch (item.category) {
    case 'gpu-rack':
    case 'cpu-rack':
    case 'storage-rack':
    case 'network-rack':
    case 'mgmt-rack':
      return rackModel(item,rackMap);
    case 'column': {
      const { w, d, h } = item.dims;
      return {
        parts: [{ geometry: box(w, h, d, 0, h / 2, 0), material: mat('concrete', () => new THREE.MeshStandardMaterial({ color: 0x8f9398, roughness: 0.9 })), tint: false, castShadow: false }],
        source: 'procedural',
        dims: { w, d, h },
      };
    }
    default:
      return mechModel(item);
  }
}

// ───────────────────────────── GLB loading ─────────────────────────────

const gltfCache = new Map<string, Promise<GLTF | null>>();
const loader = new GLTFLoader();

/**
 * Fetch + parse a GLB; resolves null when absent (dev servers answer 404 or index.html) and — without any request — when the
 * file is not a redistributable model listed in /assets/manifest.json (modelIndex.ts). Callers then keep the procedural model.
 */
export function fetchGltf(url: string): Promise<GLTF | null> {
  let p = gltfCache.get(url);
  if (!p) {
    p = (async () => {
      try {
        if (!(await isModelAllowed(url))) return null;
        const res = await fetch(url);
        if (!res.ok) return null;
        const buf = await res.arrayBuffer();
        if (buf.byteLength < 12 || new DataView(buf).getUint32(0, true) !== 0x46546c67) return null; // 'glTF'
        const base = url.slice(0, url.lastIndexOf('/') + 1);
        return await loader.parseAsync(buf, base);
      } catch {
        return null;
      }
    })();
    gltfCache.set(url, p);
  }
  return p;
}

/** Register the two compute stacks and top-of-rack bays in the sampled GB300 exterior
 * to the planned slot map. Move each stack rigidly, taking up the difference in
 * the plinth, U28 blank, upper brace and cap. Preserve the authored outer bounds.
 * Source: GB300/simready_usd/gb300.usda via tools/asset-pipeline/gb300_exterior.py. */
export function fittedGb300Height(y: number) {
  const bottom = -.04445 * THREE.MathUtils.clamp(y/.32,0,1);
  if(y < 1.348) return y + bottom * THREE.MathUtils.clamp((1.348-y)/.012,0,1);
  const switchOffset = .074 * THREE.MathUtils.clamp((y-2.010)/.072,0,1);
  return y + switchOffset * THREE.MathUtils.clamp((2.45-y)/.238,0,1);
}

/**
 * Bake a GLTF scene into parts, merged per material and fitted to the catalog footprint
 * (X/Z scaled to catalog width/depth, base at y = 0). A reference exterior
 * can keep its authored metre frame so the GLB and USD versions align on a switch.
 */
export function modelFromGltf(gltf: GLTF, item: CatalogItem, preserveReferenceFrame = false): EquipmentModel {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(scene);
  const size = bounds.getSize(new THREE.Vector3());
  const sx = size.x > 1e-3 ? item.dims.w / size.x : 1;
  const sz = size.z > 1e-3 ? item.dims.d / size.z : 1;
  const norm = new THREE.Matrix4();
  if (!preserveReferenceFrame) {
    norm.makeScale(sx, 1, sz)
      .multiply(new THREE.Matrix4().makeTranslation(-(bounds.min.x + bounds.max.x) / 2, -bounds.min.y, -(bounds.min.z + bounds.max.z) / 2));
  }

  // The reference enclosure includes a 150 mm taller top cover than
  // the planning cabinet. Register the passive cap only, leaving the
  // surveyed NIC faces at their original heights in both levels of detail.
  const gb300 = !preserveReferenceFrame && item.id==='nvidia-gb300-nvl72' && item.asset?.glb==='nvidia_dgx_gb300_simready.glb';
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const baseGeom = mesh.geometry;
    const m = new THREE.Matrix4().multiplyMatrices(norm, mesh.matrixWorld);
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = baseGeom.groups.length > 0 && Array.isArray(mesh.material) ? baseGeom.groups : [{ start: 0, count: baseGeom.index ? baseGeom.index.count : baseGeom.attributes.position.count, materialIndex: 0 }];
    for (const grp of groups) {
      const material = materials[grp.materialIndex ?? 0] ?? materials[0];
      if (!material) continue;
      const g = baseGeom.clone();
      if (groups.length > 1) {
        if (g.index) {
          const idx = g.index.array.slice(grp.start, grp.start + grp.count);
          g.setIndex(new THREE.BufferAttribute(idx, 1));
        } else {
          const n = grp.count;
          const arr = grp.start + n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
          for (let i = 0; i < n; i++) arr[i] = grp.start + i;
          g.setIndex(new THREE.BufferAttribute(arr, 1));
        }
      }
      g.clearGroups();
      g.applyMatrix4(m);
      if(gb300){
        const position=g.getAttribute('position');
        for(let i=0;i<position.count;i++){
          const y=fittedGb300Height(position.getY(i));
          if(y>2.20&&size.y>item.dims.h){
            const t=THREE.MathUtils.clamp((y-2.20)/(size.y-2.20),0,1);
            position.setY(i,2.20+t*(item.dims.h-.0075-2.20));
            // Keep the same 45 mm side channels as the parametric frame.
            const limit=item.dims.w/2-.045*THREE.MathUtils.smoothstep(t,0,.35);
            position.setX(i,position.getX(i)*2*limit/item.dims.w);
          }else position.setY(i,y);
        }
        g.computeBoundingBox();
        g.computeBoundingSphere();
      }
      // keep only attributes common to merging
      for (const name of Object.keys(g.attributes)) {
        if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
      }
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) {
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      }
      if (!g.index) {
        const n = g.attributes.position.count;
        const arr = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
        for (let i = 0; i < n; i++) arr[i] = i;
        g.setIndex(new THREE.BufferAttribute(arr, 1));
      }
      const list = byMaterial.get(material) ?? [];
      list.push(g);
      byMaterial.set(material, list);
    }
  });

  const parts: ModelPart[] = [];
  for (const [material, geoms] of byMaterial) {
    const merged = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms.map((g) => (g.index && g.index.array instanceof Uint16Array ? toUint32Index(g) : g)));
    if (geoms.length > 1 || !merged) geoms.forEach((g) => g.dispose());
    if (!merged) continue;
    const std = material as THREE.MeshStandardMaterial;
    if ('envMapIntensity' in std) std.envMapIntensity = 0.7;
    if (std.isMeshStandardMaterial && std.metalness > 0.4) std.roughness = Math.max(std.roughness, 0.38);
    if (item.id === 'nvidia-gb300-nvl72' && std.isMeshStandardMaterial) finishGb300ReferenceMetal(std);
    const emissiveLike = /screen|led|emis/i.test(material.name);
    if (emissiveLike && 'emissive' in std) {
      std.emissive = new THREE.Color(0x3aa0ff);
      std.emissiveIntensity = 1.5;
    }
    parts.push({ geometry: merged, material, tint: true, castShadow: false });
  }
  if(gb300&&size.y>item.dims.h){
    // The tallest reference feature is a side upright. Seat the two
    // planning unions on a folded cover over the recessed centre panel.
    const {w,h,d}=item.dims;
    const cover=new THREE.BoxGeometry(w-.09,.032,d-.07).translate(0,h-.0075-.016,0);
    cover.userData.component='planning-roof';
    const material=mat('rack-top',()=>new THREE.MeshStandardMaterial({color:0x1c1f23,roughness:.6,metalness:.5}));
    parts.push({geometry:cover,material,tint:true,castShadow:true});
  }
  return { parts, source: 'glb', dims: { w: item.dims.w, d: item.dims.d, h: gb300 ? Math.min(item.dims.h,size.y) : size.y } };
}

function toUint32Index(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const idx = g.index!;
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx.array), 1));
  return g;
}

export function modelUrl(item: CatalogItem, lod1 = false, base = '/assets/models/'): string | null {
  const glb = item.asset?.glb;
  if (!glb || !/^[A-Za-z0-9][A-Za-z0-9._-]*\.glb$/.test(glb)) return null;   // a file of the models directory, by its name
  return base + (lod1 ? glb.replace(/\.glb$/i, '_lod1.glb') : glb);
}

/**
 * GLBs known to be generated by the AIDC asset pipeline itself — same GLB contract (Y-up, metres, footprint centred,
 * front −Z): the 'generic_*' form-factor models from generic_build.py (generic_spec.json). The runtime
 * source of truth is the manifest allowlist (modelIndex.ts / allowedModelFiles in @aidc/core).
 */
export const GENERATED_MODELS = new Set([
  'generic_rack_afa_48u.glb', 'generic_storage_nvme_24.glb', 'generic_rack_eia48_dlc.glb', 'generic_rack_orv3_44ou_dlc.glb', 'generic_rack_orw_44ou_dlc.glb', 'generic_cdu_900x2122.glb', 'generic_cdu_1200x2400.glb',
  'generic_crah_2515x1829.glb', 'generic_crah_3099x2388.glb', 'generic_crah_3050x3407.glb', 'generic_fanwall_3600x3000.glb',
]);

export function isGeneratedModel(glb: string | undefined): boolean {
  return !!glb && GENERATED_MODELS.has(glb.toLowerCase());
}
