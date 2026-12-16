import { useDetailedGraphics } from './GraphicsDetail.tsx';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { findCatalogItem, footprintSize, rackDeviceLayout, scalableUnitTag, type CatalogItem, type EquipmentInstance, type Hall,type Project,type ProjectAnalysis,type RackSlotMap } from '@aidc/core';
import { equipmentMatrix, planToThree } from './coords.ts';
import { fetchGltf, modelFromGltf, modelUrl, proceduralModel, tintMaterial, type EquipmentModel } from './models.ts';
import { viewerStatus } from './status.ts';
import {rackDetailModel} from './rackDetailModel.ts';
import {useCaptionedParts,useRackLabelFont} from './rackLabelText.ts';
import {equipmentModelGroups, type EquipmentModelGroup} from './equipmentModelGroups.ts';
import {EquipmentStatusLeds} from './EquipmentStatusLeds.tsx';
import {useEquipmentDetail} from './equipmentDetail.ts';
import {useGraphics} from '../app/graphics.ts';
import {loadUsdExterior} from './usdExterior.ts';
import {wideRackFrame} from './wideRackDetail.ts';
import type { EquipmentMove } from './types.ts';
import { cduFlanges, serviceAssetKind, serviceEquipmentModel } from './assets/serviceEquipment.ts';
import type { CablePalette } from './cableAppearance.ts';
import { useT } from '../i18n/index.ts';
import { cachedModel, peekModel } from './modelCache.ts';
import { buildLater } from './modelQueue.ts';
import { hitCduSocket, type CduSocket, hitRackSocket, rackSockets } from './portInspection.ts';
import type { PortChoice } from './PortInspector.tsx';

const pickMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

export interface HoverInfo {
  id: string;
}

interface GroupProps {
  coolantPorts?: CduSocket[];
  onPort?: (port: PortChoice) => void;
  directHose:boolean;
  /** The library's version is taken from it (see Viewer3D): a cached model is not shown from another library. */
  catalogKey?:unknown;
  /** The group's visual key (equipmentModelGroups): all that the model is built from but the catalog, the preset and the colours. */
  modelKey:string;
  statusLeds:boolean;
  compact?:boolean;
  blanking:boolean;
  palette?: CablePalette;
  item: CatalogItem;
  rackMap?:RackSlotMap;
  reference?: EquipmentModelGroup['reference'];
  near: ReadonlySet<string>;
  detailLimit: number;
  detail:boolean;
  instances: EquipmentInstance[];
  colors: Map<string, THREE.Color> | null;
  editMode: boolean;
  onHover: (id: string | null) => void;
  onSelect: (id: string | null, additive: boolean) => void;
  onFocusEquipment?: (id:string)=>void;
  onDragStart: (inst: EquipmentInstance, item: CatalogItem, e: ThreeEvent<PointerEvent>) => void;
  suppressClick: () => boolean;
}

const WHITE = new THREE.Color(1, 1, 1);
/** The library's version, when the catalog key carries one: a model is kept under the library it was built from. */
const libraryStamp = (catalogKey?: unknown): string => typeof catalogKey === 'object' && catalogKey && 'libraryVersion' in catalogKey ? String((catalogKey as { libraryVersion?: unknown }).libraryVersion) : '';

/** The equipment's footprint as one box: what a group shows until its model is built, and all a compact view shows. */
function boxModel(item: CatalogItem): EquipmentModel {
  const {w,d,h}=item.dims,geometry=new THREE.BoxGeometry(w,h,d).translate(0,h/2,0);
  const material=new THREE.MeshStandardMaterial({color:item.asset?.color??'#738496',roughness:.85});
  return {parts:[{geometry,material,tint:true,castShadow:false}],source:'procedural',dims:item.dims,ownsMaterials:true};
}

/** A model to build, kept under `scope` by `key` (modelCache.ts). `instead`: what is shown for good when `build` cannot make it. */
interface ModelPlan { scope: object; key: string; ownsMaterials: boolean; build: () => EquipmentModel; instead?: () => EquipmentModel }

function makeModel(plan: ModelPlan): EquipmentModel {
  try { return cachedModel(plan.scope, plan.key, plan.ownsMaterials, plan.build); }
  catch (error) { if (!plan.instead) throw error; return plan.instead(); }
}

/**
 * The plan's model: the one kept already, at once; else what `standIn` gives until it is built — in a task of its own, after
 * the other groups' (modelQueue.ts). Built where React renders, as they were, the first models of the 3D view held the page
 * for all of them at once: measured on a desktop, 1.3–1.8 s at the first opening of a view and 1.5–2.5 s at the first switch
 * to the presentation preset. One a task, the page gets a turn between each.
 */
function useBuiltModel(plan: ModelPlan | null, standIn: () => EquipmentModel | undefined): EquipmentModel | undefined {
  const kept = plan ? peekModel(plan.scope, plan.key) : undefined;
  const [built, setBuilt] = useState<{ plan: ModelPlan; model: EquipmentModel } | null>(null);
  useEffect(() => {
    if (!plan || peekModel(plan.scope, plan.key)) return;
    let alive = true;
    const cancel = buildLater(() => {
      if (alive) setBuilt({ plan, model: makeModel(plan) });
    });
    return () => { alive = false; cancel(); };
  }, [plan]);
  return kept ?? (plan && built?.plan === plan ? built.model : standIn());
}

/** The cable colours a model is built with: they are in a cached model's key. */
const paletteKey = (palette?: CablePalette) => palette ? Object.values(palette).map(entry => entry.color).join(',') : '';

function disposeProcedural(model: EquipmentModel, ownsMaterials: boolean) {
  if (model.shared) return;   // the model cache's to dispose
  for (const part of model.parts) {
    part.geometry.dispose();
    if (ownsMaterials || model.ownsMaterials) {
      for (const material of Array.isArray(part.material) ? part.material : [part.material]) material.dispose();
    }
  }
  for (const { plane } of model.labels ?? []) plane.dispose();
}
/** above this many instances of one catalog item the viewer loads the LOD1 GLB */
export const LOD1_MIN_INSTANCES = 60;

function EquipmentGroup({ catalogKey, modelKey, directHose, statusLeds, item, rackMap, detail, blanking, instances, colors, editMode, onHover, onSelect, coolantPorts, onPort, onFocusEquipment, onDragStart, suppressClick, palette, compact, reference, near, detailLimit }: GroupProps) {
  const t = useT();
  const detailed = useDetailedGraphics();
  const parametricDetail = item.asset?.parametricDetail;
  const serviceKind = (detailed || item.category === 'cdu') && item.dims.w > 0.15 && item.dims.d > 0.15 && item.dims.h > 0.15
    ? serviceAssetKind(item.category)
    : null;
  // Built once and kept (modelCache.ts), by the group's key: opening the view again, or switching the preset back, shows what
  // was built before. Kept under the item: equipmentModelGroups tells a changed catalog by the item being another object, and
  // the item is the same object for as long as the catalog is — across openings of the view, unlike the catalog key of Viewer3D.
  const plan = useMemo<ModelPlan | null>(() => {
    if (compact) return null;
    const scope = item, version = libraryStamp(catalogKey);
    const colours = paletteKey(palette), rack = detailed&&!parametricDetail;
    if (parametricDetail === 'orw-frame') return { scope, key: `${version}|${modelKey}|frame`, ownsMaterials: true, build: () => wideRackFrame(item.dims,false) };
    if (detail && rackMap) return { scope, key: `${version}|${modelKey}|${rack}|${colours}`, ownsMaterials: true, build: () => rackDetailModel(item,rackMap,findCatalogItem,rack,palette,blanking) };
    // Slim or custom service dimensions are more than the service builder can make: the procedural model stands in for good.
    if (serviceKind) return { scope, key: `${version}|${modelKey}|service|${detailed}`, ownsMaterials: false, build: () => serviceEquipmentModel(serviceKind,item.dims,detailed,item.cdu?.pipeConnections,directHose), instead: () => proceduralModel(item,rackMap) };
    return null;
  },[item,rackMap,detail,detailed,serviceKind,palette,blanking,compact,parametricDetail,directHose,catalogKey,modelKey]);
  const box = useMemo(() => boxModel(item), [item]);
  const procedural = useMemo(() => compact ? undefined : proceduralModel(item, rackMap), [compact, item, rackMap]);
  const lastBuilt = useRef<EquipmentModel | undefined>(undefined);
  // A model kept already is shown at once; one to build, once it is built. Until then the group shows what it showed last —
  // through a switch of the preset, the model of the preset before — or, where there is none, its footprint.
  // Every branch above gives a model: the box stands in for the one case there is none of them.
  const fallback = useBuiltModel(plan, () => compact ? box : plan ? lastBuilt.current ?? box : procedural) ?? box;
  useEffect(() => { if (fallback && fallback !== box && fallback !== procedural) lastBuilt.current = fallback; }, [fallback, box, procedural]);
  const referenceExterior = reference?.glb;
  const usdFile = reference?.nearUsd;
  // LOD choice follows the instance count on every render: the effect below re-runs when the count crosses LOD1_MIN_INSTANCES (an edit,
  // a regenerate or a project switch that keeps this catalog item), not only at mount (backlog T2 #9)
  const preferLod1 = referenceExterior ? instances.length > 8 : !detailed && instances.length > LOD1_MIN_INSTANCES;
  const glbUrl = useMemo(() => {
    const refItem = referenceExterior ? { ...item, asset: { glb: referenceExterior } } : undefined;
    const source = refItem ?? item;
    return compact || (!refItem && (serviceKind || detail)) ? undefined
      : modelUrl(source, preferLod1) ?? modelUrl(source, false);
  }, [item, referenceExterior, compact, serviceKind, detail, preferLod1]);
  const [glb, setGlb] = useState<{ url: string; model: EquipmentModel } | null>(null);
  const model = glbUrl && glb?.url === glbUrl ? glb.model : fallback;
  // Captions wait for the font without rebuilding the rack: two extra parts, appended to whichever model is shown.
  const labelFont = useRackLabelFont();
  const shownParts = useCaptionedParts(model, labelFont);
  const clickTimer=useRef<number|null>(null);
  const cancelClick=()=>{if(clickTimer.current!==null){window.clearTimeout(clickTimer.current);clickTimer.current=null;}};
  useEffect(()=>()=>cancelClick(),[]);

  useEffect(() => {
    if (!glbUrl) return;
    let alive = true;
    const refItem = referenceExterior ? { ...item, asset: { glb: referenceExterior } } : undefined;
    const source = refItem ?? item;
    viewerStatus.glbPending++;
    (async () => {
      let g = await fetchGltf(glbUrl);
      if (!g && preferLod1) {
        const u0 = modelUrl(source, false);
        if (u0) g = await fetchGltf(u0);
      }
      if (alive && g) {
        setGlb({ url: glbUrl, model: modelFromGltf(g, source, !!usdFile) });
        viewerStatus.glbLoaded++;
      }
    })().finally(() => {
      viewerStatus.glbPending--;
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glbUrl, item.id, preferLod1, referenceExterior, usdFile]);
  useEffect(()=>()=>disposeProcedural(fallback,detail),[fallback,detail]);
  useEffect(() => {
    if (!glb) return;
    return () => {
      for (const part of glb.model.parts) part.geometry.dispose();
    };
  }, [glb]);

  const [usd, setUsd] = useState<{ file: string; parts: EquipmentModel['parts'] }>();
  const nearby = instances.some(instance => near.has(instance.id));
  const needsUsd = !!usdFile && nearby;
  useEffect(() => {
    if (!needsUsd || !usdFile) return;
    let alive = true;
    void loadUsdExterior(usdFile).then(parts => {
      if (parts && alive) setUsd({ file: usdFile, parts });
    });
    return () => { alive = false; };
  }, [needsUsd, usdFile]);
  const nearPlan = useMemo<ModelPlan | null>(() => {
    if (!nearby) return null;
    const scope = item, version = libraryStamp(catalogKey), colours = paletteKey(palette);
    if (parametricDetail === 'orw-frame') return { scope, key: `${version}|${modelKey}|near-frame`, ownsMaterials: true, build: () => wideRackFrame(item.dims,true) };
    if (parametricDetail === 'helios-rack' && rackMap) return { scope, key: `${version}|${modelKey}|near|${colours}`, ownsMaterials: true, build: () => rackDetailModel(item,rackMap,findCatalogItem,true,palette,blanking) };
    return null;
  }, [nearby,parametricDetail,item,rackMap,palette,blanking,catalogKey,modelKey]);
  // The near detail comes once it is built: until then the group shows its model.
  const nearModel = useBuiltModel(nearPlan, () => undefined);
  useEffect(() => () => { if (nearModel) disposeProcedural(nearModel,true); },[nearModel]);
  const nearModelParts = useCaptionedParts(nearModel, labelFont);
  const nearParts = needsUsd && usd?.file === usdFile ? usd?.parts : nearModelParts;
  const flanges = useMemo(() => referenceExterior ? cduFlanges(item,directHose) : [],[item,directHose,referenceExterior]);
  useEffect(()=>()=>flanges.forEach(part=>{part.geometry.dispose();part.material.dispose();}),[flanges]);
  const nearInstances = useMemo(() => nearParts ? instances.filter(instance => near.has(instance.id)) : [], [near, nearParts, instances]);
  const baseInstances = useMemo(() => nearParts ? instances.filter(instance => !near.has(instance.id)) : instances, [near, nearParts, instances]);

  const count = instances.length;
  const inspectionSlots = useMemo(() => rackMap && rackDeviceLayout(item,rackMap,findCatalogItem).devices
    .filter(device => device.kind !== 'passive')
    .map(({slot,widthM,depthM,heightM,centerM,frontM}) => {
      const device = t(`rackconfig.inspection.${slot.role ?? slot.category}`);
      const range = slot.units > 1 ? `${slot.uStart}–${slot.uEnd}` : String(slot.uStart);
      return {
        title: slot.nodeIndex === undefined ? device : t('rackconfig.inspection.numbered', {device, number: slot.nodeIndex + 1}),
        location: t('rackconfig.inspection.location', {range, unit: rackMap.unit}),
        size: [widthM,heightM,depthM],
        center: [0,centerM,depthM/2-frontM],
      };
    }), [item,rackMap,t]);
  const pick = useMemo(() => {
    const { w, d, h } = item.dims;
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(0, h / 2, 0);
    const m = new THREE.InstancedMesh(g, pickMaterial, count);
    m.castShadow = true;
    m.receiveShadow = false;
    m.userData.pick = true;
    return m;
  }, [item.dims, count]);

  useLayoutEffect(() => {
    const mat = new THREE.Matrix4();
    pick.userData.equipmentIds = instances.map(e => e.id);
    pick.userData.category = item.category;
    pick.userData.catalogId = item.id;
    pick.userData.inspectionSlots = inspectionSlots;
    pick.userData.inspectionRackNames = instances.map(e => t('rackconfig.inspection.rack', {
      tag: scalableUnitTag(e.tag || e.id),
    }));
    instances.forEach((e, i) => pick.setMatrixAt(i, equipmentMatrix(e.position.x, e.position.y, e.rotationDeg, e.elevation ?? 0, mat)));
    pick.instanceMatrix.needsUpdate = true;
    pick.boundingSphere = null;
    pick.boundingBox = null;
  }, [instances, pick, item.id, item.category, inspectionSlots, t]);

  useEffect(() => () => {
    pick.geometry.dispose();
    pick.dispose();
  }, [pick]);

  return (
    <group userData={{...(model.rackBlanking?{aidcRackBlanking:{...model.rackBlanking,component:'state',equipmentIds:instances.map(e=>e.id)}}:{}),...(model.rackMounting?{aidcRackMounting:{...model.rackMounting,component:'state',equipmentIds:instances.map(e=>e.id)}}:{})}}>
      <EquipmentMeshes parts={shownParts ?? model.parts} instances={baseInstances} capacity={count} catalogId={item.id} colors={colors} statusLeds={statusLeds} />
      {flanges.length>0 && <EquipmentMeshes parts={flanges} instances={glb?instances:nearInstances} capacity={count} catalogId={item.id} colors={null} statusLeds={false} />}
      {nearParts && <EquipmentMeshes parts={nearParts} instances={nearInstances} capacity={Math.min(detailLimit, count)} catalogId={item.id} colors={colors} statusLeds={statusLeds} nearby usd={needsUsd} />}
      <primitive
        object={pick}
        onPointerMove={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          if (e.instanceId != null) onHover(instances[e.instanceId]?.id ?? null);
        }}
        onPointerOut={() => onHover(null)}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          if (e.instanceId == null) return;
          if (suppressClick()) return;
          const ne = e.nativeEvent;
          const id=instances[e.instanceId].id,additive=ne.shiftKey||ne.ctrlKey||ne.metaKey;cancelClick();
          if (onPort && !editMode && !compact && !additive && ne.button === 0 && ne.detail < 2 && e.delta <= 4) {
            const socket = rackMap ? hitRackSocket(e.ray, instances[e.instanceId], rackSockets(item, rackMap))
              : item.category === 'cdu' && coolantPorts && hitCduSocket(e.ray, id, coolantPorts);
            if (socket) {
              onPort({ equipmentId: id, key: socket.key });
              return;
            }
          }
          if(!editMode&&!additive&&item.category.endsWith('-rack')&&onFocusEquipment){if(ne.detail<2)clickTimer.current=window.setTimeout(()=>{clickTimer.current=null;onSelect(id,false);},350);}else onSelect(id,additive);
        }}
        onDoubleClick={(e:ThreeEvent<MouseEvent>)=>{e.stopPropagation();cancelClick();if(e.instanceId==null||editMode||suppressClick()||e.nativeEvent.shiftKey||e.nativeEvent.ctrlKey||e.nativeEvent.metaKey)return;onFocusEquipment?.(instances[e.instanceId].id);}}
        onPointerDown={(e: ThreeEvent<PointerEvent>) => {
          if (!editMode || e.instanceId == null || e.nativeEvent.button !== 0) return;
          e.stopPropagation();
          onDragStart(instances[e.instanceId], item, e);
        }}
      />
    </group>
  );
}

function edgeFrameGeometry(w: number, h: number, d: number, t: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const hw = w / 2 + t;
  const hd = d / 2 + t;
  const add = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    g.translate(x, y, z);
    parts.push(g);
  };
  for (const y of [-t / 2, h + t / 2]) {
    add(2 * hw, t, t, 0, y, -hd);
    add(2 * hw, t, t, 0, y, hd);
    add(t, t, 2 * hd, -hw, y, 0);
    add(t, t, 2 * hd, hw, y, 0);
  }
  for (const x of [-hw, hw]) for (const z of [-hd, hd]) add(t, h + t, t, x, h / 2, z);
  return mergeAll(parts);
}

function mergeAll(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // manual merge for non-indexed box pieces (BoxGeometry is indexed; convert)
  const nonIdx = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  let n = 0;
  for (const p of nonIdx) n += p.attributes.position.count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  let o = 0;
  for (const p of nonIdx) {
    pos.set(p.attributes.position.array as Float32Array, o * 3);
    nor.set(p.attributes.normal.array as Float32Array, o * 3);
    o += p.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}

const EQUIPMENT_MESH_METADATA = [
  'aidcCoolantExterior', 'aidcRackBlanking', 'aidcHostExterior',
  'aidcManagedSwitchExterior', 'aidcNetworkCableEntries', 'aidcRackMounting', 'aidcRackCaption',
];

const NO_RAYCAST = () => {};

function EquipmentMeshes({ parts, instances, capacity, catalogId, colors, statusLeds, nearby, usd }: {
  parts: EquipmentModel['parts'];
  instances: EquipmentInstance[];
  capacity: number;
  catalogId: string;
  colors: Map<string, THREE.Color> | null;
  statusLeds: boolean;
  nearby?: boolean;
  usd?: boolean;
}) {
  const meshes = useMemo(() => parts.map(part => {
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, capacity);
    mesh.castShadow = part.castShadow;
    mesh.receiveShadow = true;
    // Equipment already owns a 12-triangle pick box. Keep wheel and drag raycasts off all dense exteriors.
    mesh.raycast = NO_RAYCAST;
    for (const key of EQUIPMENT_MESH_METADATA) {
      if (part.geometry.userData[key]) mesh.userData[key] = part.geometry.userData[key];
    }
    if (nearby && usd) mesh.userData.aidcUsdDetail = true;
    return mesh;
  }), [parts, capacity, nearby, usd]);
  useLayoutEffect(() => {
    meshes.forEach((mesh, i) => {
      const { material } = parts[i];
      if (!Array.isArray(material) && material.name === 'aidc-rack-status-led') mesh.visible = statusLeds;
    });
  }, [meshes, parts, statusLeds]);
  useLayoutEffect(() => {
    const ids = instances.map(e => e.id);
    const matrices = instances.map(e => equipmentMatrix(e.position.x, e.position.y, e.rotationDeg, e.elevation ?? 0));
    for (const mesh of meshes) {
      mesh.count = instances.length;
      mesh.userData.equipmentIds = ids;
      mesh.userData.catalogId = catalogId;
      matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingSphere = null;
      mesh.boundingBox = null;
    }
  }, [meshes, instances, catalogId]);
  useLayoutEffect(() => {
    meshes.forEach((mesh, i) => {
      const part = parts[i];
      if (!part.tint) return;
      const tint = tintMaterial();
      mesh.material = !colors ? part.material : Array.isArray(part.material) ? part.material.map(() => tint) : tint;
      if (colors || mesh.instanceColor) {
        instances.forEach((item, index) => mesh.setColorAt(index, colors?.get(item.id) ?? WHITE));
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    });
  }, [colors, instances, meshes, parts]);
  useEffect(() => () => { for (const mesh of meshes) mesh.dispose(); }, [meshes]);
  return instances.length ? meshes.map((mesh, i) => <primitive key={i} object={mesh} />) : null;
}

const selectMat = new THREE.MeshBasicMaterial({color: 0x58aaff, toneMapped:false});
const hoverMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.2, toneMapped: false });

function Frames({ ids, byId, material, thickness, catalogKey }: { ids: string[]; byId: Map<string, EquipmentInstance>; material: THREE.Material; thickness: number; catalogKey?: unknown }) {
  const geom = useMemo(() => {
    viewerStatus.frameBuilds++;
    const geos: THREE.BufferGeometry[] = [];
    const m = new THREE.Matrix4();
    for (const id of ids) {
      const e = byId.get(id);
      if (!e) continue;
      const item = findCatalogItem(e.catalogId);
      if (!item) continue;
      const g = edgeFrameGeometry(item.dims.w, item.dims.h, item.dims.d, thickness);
      g.applyMatrix4(equipmentMatrix(e.position.x, e.position.y, e.rotationDeg, e.elevation ?? 0, m));
      geos.push(g);
    }
    return geos.length ? mergeAll(geos) : null;
  }, [ids, byId, thickness, catalogKey]);
  useEffect(() => () => geom?.dispose(), [geom]);
  if (!geom) return null;
  return <mesh geometry={geom} material={material} raycast={() => null} />;
}

export interface EquipmentLayerProps {
  coolantPorts?: CduSocket[];
  onPort?: (port: PortChoice) => void;
  directHoseCdus?:ReadonlySet<string>;
  compact?:boolean;
  adaptiveDetail?: boolean;
  statusLeds?: boolean;
  animateStatusLeds?: boolean;
  blankingOverride?:boolean;
  palette?: CablePalette;
  catalogKey?: unknown;
  hall: Hall;
  project: Project;
  analysis?:ProjectAnalysis|null;
  items: EquipmentInstance[];
  colors: Map<string, THREE.Color> | null;
  selection: string[];
  editMode: boolean;
  onSelect: (id: string | null, additive: boolean) => void;
  onFocusEquipment?: (id:string)=>void;
  onMoveEquipment?: (moves: EquipmentMove[]) => void;
  tooltip: (e: EquipmentInstance, item: CatalogItem) => { title: string; lines: string[] };
}

export function EquipmentLayer({ hall, project, directHoseCdus, items, analysis, colors, selection, editMode, onSelect, coolantPorts, onPort, onFocusEquipment, onMoveEquipment, tooltip, palette, catalogKey, blankingOverride, compact, adaptiveDetail = true, statusLeds = true, animateStatusLeds = true }: EquipmentLayerProps) {
  viewerStatus.layerRenders++;
  const groups = useMemo(()=>equipmentModelGroups(items,analysis,blankingOverride,compact,directHoseCdus),[items,analysis,blankingOverride,compact,directHoseCdus,catalogKey]);
  const configuredLimit = useGraphics(state => state.options.openUsdRackLimit);
  const detailLimit = adaptiveDetail ? configuredLimit : 0;
  const near = useEquipmentDetail(groups, detailLimit);
  const byId = useMemo(() => new Map(items.map((e) => [e.id, e])), [items]);

  const [hover, setHover] = useState<string | null>(null);
  const hoverTimer = useRef<number | null>(null);
  useEffect(() => () => { if (hoverTimer.current) window.clearTimeout(hoverTimer.current); }, []);
  const onHover = (id: string | null) => {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    if (id === null) hoverTimer.current = window.setTimeout(() => setHover(null), 60);
    else
      setHover((prev) => {
        if (prev !== id) viewerStatus.hoverChanges++;
        return id;
      });
  };

  // ───── drag (edit mode) ─────
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls);
  type DragMember = { inst: EquipmentInstance; item: CatalogItem; start: { x: number; y: number } };
  type DragState = { anchor: DragMember; members: DragMember[]; delta: { x: number; y: number } };
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const grab = useRef({ x: 0, y: 0, height: 0 });
  const suppressClickUntil = useRef(0);

  const onDragStart = (inst: EquipmentInstance, item: CatalogItem, e: ThreeEvent<PointerEvent>) => {
    grab.current = { x: e.point.x - inst.position.x, y: -e.point.z - inst.position.y, height: e.point.y };
    const ids = selection.includes(inst.id) && selection.length > 1 ? selection : [inst.id];
    const members = ids.flatMap((id): DragMember[] => {
      const member = byId.get(id);
      const memberItem = member ? findCatalogItem(member.catalogId) : undefined;
      return member && memberItem ? [{ inst: member, item: memberItem, start: { ...member.position } }] : [];
    });
    const anchor = members.find((x) => x.inst.id === inst.id) ?? { inst, item, start: { ...inst.position } };
    setDrag({ anchor, members: members.length ? members : [anchor], delta: { x: 0, y: 0 } });
  };

  useEffect(() => {
    if (!drag) return;
    const ctrl = controls as unknown as { enabled: boolean } | null;
    if (ctrl) ctrl.enabled = false;
    const el = gl.domElement;
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -grab.current.height);
    const ray = new THREE.Raycaster();
    const hit = new THREE.Vector3();
    const ndc = new THREE.Vector2();
    const { sx, sy } = footprintSize(drag.anchor.item.dims, drag.anchor.inst.rotationDeg);
    const tile = hall.tileSize || 0.6;
    const move = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      if (!ray.ray.intersectPlane(plane, hit)) return;
      let x = hit.x - grab.current.x;
      let y = -hit.z - grab.current.y;
      x = Math.round((x - sx / 2) / tile) * tile + sx / 2;
      y = Math.round((y - sy / 2) / tile) * tile + sy / 2;
      const cur = dragRef.current;
      if (!cur) return;
      let dx = x - cur.anchor.start.x;
      let dy = y - cur.anchor.start.y;
      let minDx = -Infinity;
      let maxDx = Infinity;
      let minDy = -Infinity;
      let maxDy = Infinity;
      for (const m of cur.members) {
        const fp = footprintSize(m.item.dims, m.inst.rotationDeg);
        minDx = Math.max(minDx, fp.sx / 2 - m.start.x);
        maxDx = Math.min(maxDx, hall.width - fp.sx / 2 - m.start.x);
        minDy = Math.max(minDy, fp.sy / 2 - m.start.y);
        maxDy = Math.min(maxDy, hall.depth - fp.sy / 2 - m.start.y);
      }
      dx = Math.min(maxDx, Math.max(minDx, dx));
      dy = Math.min(maxDy, Math.max(minDy, dy));
      if (cur.delta.x !== dx || cur.delta.y !== dy) setDrag({ ...cur, delta: { x: dx, y: dy } });
    };
    const up = () => {
      const cur = dragRef.current;
      if (cur && (Math.abs(cur.delta.x) > 1e-9 || Math.abs(cur.delta.y) > 1e-9)) {
        const moves: EquipmentMove[] = cur.members.map((m) => ({ id: m.inst.id, position: { x: m.start.x + cur.delta.x, y: m.start.y + cur.delta.y } }));
        onMoveEquipment?.(moves);
        suppressClickUntil.current = performance.now() + 150;
      }
      setDrag(null);
    };
    const cancel = () => setDrag(null);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
    window.addEventListener('pointercancel', cancel, { once: true });
    window.addEventListener('blur', cancel, { once: true });
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
      if (ctrl) ctrl.enabled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.anchor.inst.id]);

  const hoverIds = useMemo(() => (hover ? [hover] : []), [hover]);
  const hovered = hover ? byId.get(hover) : undefined;
  const hoveredItem = hovered ? findCatalogItem(hovered.catalogId) : undefined;
  const tip = hovered && hoveredItem && window.__AIDC_VIEWER_FLAGS?.tooltip !== false ? tooltip(hovered, hoveredItem) : null;

  return (
    <group>
      {groups.map((g) => (
        <EquipmentGroup key={`${g.key}|${g.item.asset?.glb ?? ''}`} modelKey={g.key} catalogKey={catalogKey} item={g.item} statusLeds={statusLeds} directHose={g.directHose} rackMap={g.rackMap} reference={g.reference} near={near} detailLimit={detailLimit} detail={g.detail} compact={compact} blanking={g.blanking} instances={g.instances} colors={colors} editMode={editMode} onHover={onHover} onSelect={onSelect} coolantPorts={coolantPorts} onPort={onPort} onFocusEquipment={onFocusEquipment} onDragStart={onDragStart} suppressClick={() => performance.now() < suppressClickUntil.current} palette={palette} />
      ))}
      {statusLeds && <EquipmentStatusLeds groups={groups} compact={!!compact} animate={animateStatusLeds} project={project} analysis={analysis} />}
      <Frames ids={selection} byId={byId} material={selectMat} thickness={0.007} catalogKey={catalogKey} />
      {hover && !selection.includes(hover) && <Frames ids={hoverIds} byId={byId} material={hoverMat} thickness={0.012} catalogKey={catalogKey} />}
      {drag && drag.members.map((m) => (
        <mesh key={m.inst.id} position={planToThree(m.start.x + drag.delta.x, m.start.y + drag.delta.y, (m.inst.elevation ?? 0) + m.item.dims.h / 2)} rotation={[0, (m.inst.rotationDeg * Math.PI) / 180, 0]} raycast={() => null}>
          <boxGeometry args={[m.item.dims.w, m.item.dims.h, m.item.dims.d]} />
          <meshBasicMaterial color="#22d3ee" transparent opacity={0.35} depthWrite={false} />
        </mesh>
      ))}
      {tip && hovered && hoveredItem && !drag && (
        <Html position={planToThree(hovered.position.x, hovered.position.y, (hovered.elevation ?? 0) + hoveredItem.dims.h + 0.35)} center zIndexRange={[40, 30]} style={{ pointerEvents: 'none' }}>
          <div
            style={{
              background: 'var(--floating-bg)',
              border: '1px solid var(--border-strong)',
              borderRadius: 'var(--radius)',
              padding: '6px 9px',
              color: 'var(--text-primary)',
              font: '12px/1.35 system-ui, sans-serif',
              whiteSpace: 'nowrap',
              boxShadow: '0 4px 14px color-mix(in srgb, var(--shadow-ink) 45%, transparent)',
              transform: 'translateY(-50%)',
            }}
          >
            <div style={{ fontWeight: 600, color: 'var(--success-text)' }}>{tip.title}</div>
            {tip.lines.map((l, i) => (
              <div key={i} style={{ opacity: 0.85 }}>
                {l}
              </div>
            ))}
          </div>
        </Html>
      )}
    </group>
  );
}
