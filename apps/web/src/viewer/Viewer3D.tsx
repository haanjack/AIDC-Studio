import {RackLighting} from './RackLighting.tsx';
import {rackReplay,RackDemoClock,RackDemoReadout,RackReplayContext} from './RackDemo.tsx';
import {useWorkloadNav} from '../app/workloadNav.ts';
import {cableAppearance,cableVisualKind,type CableVisualKind} from './cableAppearance.ts';
import {connectedRackCable} from './connectedRackCable.ts';
import {RackDeviceHighlight} from './RackDeviceHighlight.tsx';
import {RackCableDrops,type RackCableSummary} from './RackCableDrops.tsx';
import {RackPortHardware} from './RackPortHardware.tsx';
import { cableJacket, cableViewRuns, cableViewRows, rackCableGroups, resolveCatalog, type CablePlanRow, type CableRun } from '@aidc/core';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useShallow } from 'zustand/react/shallow';
import * as THREE from 'three';
import { Canvas, events as createPointerEvents, useFrame, useThree, type GLProps } from '@react-three/fiber';
import { PerformanceMonitor, Stats } from '@react-three/drei';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { exportSceneGlb } from './assets/exportGlb.ts';
import { nativePortMap } from './assets/nativePorts.ts';
import { useEnergy } from '../app/energy.ts';
import { buildHallPrims, findCatalogItem, type CatalogItem, type EquipmentInstance, type Project } from '@aidc/core';
import { projectReviewRecipe } from './assets/reviewRecipe.ts';
import { nativeInteriorViews } from './assets/nativeCamera.ts';
import { nativeReflectionVolumes } from './assets/nativeReflections.ts';
import { GraphicsDetailOverride } from './GraphicsDetail.tsx';
import { Airflow } from './Airflow.tsx';
import { FlowPlaybackControls } from './FlowPlaybackControls.tsx';
import { fmtNum } from '../app/format.ts';
import { useFlowPlayback } from '../app/flowPlayback.ts';
import { AIR_PATH_COLORS, AirPathOverlay } from './AirPaths.tsx';
import { CameraRig, type RigHandle } from './CameraRig.tsx';
import { CATEGORY_COLORS, NETWORK_ROLE_COLORS, WAVE_COLORS, cfdGradientCss, valueColor, valueGradientCss } from './colormap.ts';
import { Containments } from './Containment.tsx';
import { EquipmentLayer } from './Equipment.tsx';
import { prepareField, rackInletTemp, type PreparedField } from './field.ts';
import { HallLights, HallShell } from './Hall.tsx';
import { Labels } from './Labels.tsx';
import { PlainRender, PostFX } from './PostFX.tsx';
import { viewerStatus } from './status.ts';
import { FloorHeatmap, ThermalSlice, ThermalVolume } from './Thermal.tsx';
import { Trays } from './Trays.tsx';
import {HydraulicOverlay,HydraulicLegend} from './HydraulicOverlay.tsx';
import {useHydraulics} from '../app/hydraulics.ts';
import { cableEndLabels, CableEndLabels } from './CableEndLabels.tsx';
import { isDesignOf, libraryCache, useApp } from '../store/appStore.ts';
import { cduSockets, rackInspection } from './portInspection.ts';
import { CduTargets, PortInspector, SocketMarker, type PortChoice } from './PortInspector.tsx';
import {trayCableRoutePaths} from './trayCableRouting.ts';
import { CableRuns } from './CableRuns.tsx';
import { PowerPathOverlay } from './PowerPath.tsx';
import { Penetrations } from './Penetrations.tsx';
import { useT, type Translator as Tr } from '../i18n/index.ts';
import { equipmentTooltip } from '../view2d/equipmentTooltip.ts';
import { CutPlane3D } from '../view2d/CutPlane3D.tsx';
import { FrameGate3D, useGesture2D } from '../view2d/FrameGate3D.tsx';
import { graphicsDpr, useGraphics } from '../app/graphics.ts';
import {PreviewIdleGate,usePreviewActivity,type PreviewPauseReason} from './PreviewActivity.tsx';
import {linkBefore, programGate} from './programGate.ts';

// Canvas creation is asynchronous. A workspace can close before its event source mounts.
function viewerPointerEvents(store: Parameters<typeof createPointerEvents>[0]) {
  const manager = createPointerEvents(store);
  return { ...manager, connect: (target: HTMLElement) => { if (target) manager.connect?.(target); } };
}

const createViewerRenderer: Extract<GLProps, (props: never) => unknown> = (defaultProps) => {
  const attrs = {
    ...defaultProps,
    antialias: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance' as const,
    stencil: false,
    alpha: false,
  };
  const canvas = attrs.canvas as HTMLCanvasElement;
  const context = canvas.getContext('webgl2', attrs) as WebGL2RenderingContext | null;
  if (!context) throw new Error('WebGL2 context is unavailable.');
  return new THREE.WebGLRenderer({ ...attrs, canvas, context });
};

import {rackLightingEnabled} from './types.ts';
import type { ColorMode, ViewerApi, Viewer3DProps } from './types.ts';

type Legend =
  | { kind: 'none' }
  | { kind: 'ramp'; title: string; unit: string; min: number; max: number; gradient: string }
  | { kind: 'swatches'; title: string; entries: { label: string; color: string }[] };

const RACK_CATS = new Set(['gpu-rack', 'cpu-rack', 'storage-rack', 'network-rack', 'mgmt-rack']);
const CAT_LABEL_KEY: Record<string, string> = {
  'gpu-rack': 'shell.viewer.cat.gpuRack',
  'cpu-rack': 'shell.viewer.cat.cpuRack',
  'storage-rack': 'shell.viewer.cat.storageRack',
  'network-rack': 'shell.viewer.cat.networkRack',
  'mgmt-rack': 'shell.viewer.cat.mgmtRack',
};
const CAT_ABBR: Record<string, string> = { cdu: 'CDU', crah: 'CRAH' };
const catLabel = (t: Tr, k: string) => (CAT_LABEL_KEY[k] ? t(CAT_LABEL_KEY[k]) : CAT_ABBR[k] ?? k);
const ROLE_LABEL: Record<string, string> = {
  'scale-out-leaf': 'Scale-out Leaf',
  'scale-out-spine': 'Scale-out Spine',
  'scale-out-core': 'Core',
  frontend: 'Front-end',
  storage: 'Storage',
  oob: 'OOB',
  mixed: 'Mixed',
};
const roleLabel = (t: Tr, r: string) => (r === 'none' ? t('shell.viewer.role.none') : ROLE_LABEL[r] ?? r);

function computeColors(
  mode: ColorMode,
  items: EquipmentInstance[],
  rackValues: Record<string, number> | undefined,
  rackValueRange: [number, number] | undefined,
  field: PreparedField | null,
  t: Tr,
): { colors: Map<string, THREE.Color> | null; legend: Legend } {
  if (mode === 'realistic') return { colors: null, legend: { kind: 'none' } };
  const colors = new Map<string, THREE.Color>();
  const neutral = new THREE.Color('#4a4f56');
  if (mode === 'category') {
    const seen = new Set<string>();
    for (const e of items) {
      const item = findCatalogItem(e.catalogId);
      if (!item) continue;
      const c = CATEGORY_COLORS[item.category] ?? CATEGORY_COLORS.other;
      colors.set(e.id, new THREE.Color(c));
      seen.add(item.category);
    }
    return { colors, legend: { kind: 'swatches', title: t('shell.viewer.legend.category'), entries: [...seen].map((k) => ({ label: catLabel(t, k), color: CATEGORY_COLORS[k] ?? CATEGORY_COLORS.other })) } };
  }
  if (mode === 'wave') {
    const waves = [...new Set(items.map((e) => e.waveId ?? '-'))].sort();
    for (const e of items) colors.set(e.id, new THREE.Color(WAVE_COLORS[waves.indexOf(e.waveId ?? '-') % WAVE_COLORS.length]));
    return { colors, legend: { kind: 'swatches', title: t('shell.viewer.legend.wave'), entries: waves.map((w, i) => ({ label: w, color: WAVE_COLORS[i % WAVE_COLORS.length] })) } };
  }
  if (mode === 'network-role') {
    const seen = new Set<string>();
    for (const e of items) {
      const item = findCatalogItem(e.catalogId);
      const role = e.networkRole ?? (item?.category === 'network-rack' ? 'mixed' : 'none');
      colors.set(e.id, new THREE.Color(NETWORK_ROLE_COLORS[role] ?? NETWORK_ROLE_COLORS.none));
      seen.add(role);
    }
    return { colors, legend: { kind: 'swatches', title: t('shell.viewer.legend.networkRole'), entries: [...seen].map((r) => ({ label: roleLabel(t, r), color: NETWORK_ROLE_COLORS[r] ?? NETWORK_ROLE_COLORS.none })) } };
  }
  // value modes
  const values = new Map<string, number>();
  for (const e of items) {
    const item = findCatalogItem(e.catalogId);
    if (!item) continue;
    let v = rackValues?.[e.id];
    if (v === undefined) {
      if (mode === 'power') v = (item.power?.nameplateKW ?? NaN) * (e.loadFactor ?? 1);
      else v = field && RACK_CATS.has(item.category) ? rackInletTemp(field, e, item) : NaN;
    }
    if (Number.isFinite(v)) values.set(e.id, v!);
  }
  let range = rackValueRange;
  if (!range) {
    if (mode === 'power') range = [0, Math.max(1, ...values.values())];
    else range = [20, 40];
  }
  const span = Math.max(1e-6, range[1] - range[0]);
  for (const e of items) {
    const v = values.get(e.id);
    colors.set(e.id, v === undefined ? neutral.clone() : valueColor((v - range[0]) / span));
  }
  return {
    colors,
    legend: mode === 'power' ? { kind: 'ramp', title: t('shell.viewer.legend.rackPower'), unit: 'kW', min: range[0], max: range[1], gradient: valueGradientCss() } : { kind: 'ramp', title: t('shell.viewer.legend.rackInlet'), unit: '°C', min: range[0], max: range[1], gradient: valueGradientCss() },
  };
}

function SceneSetup({ items, shadowKey, contextLost, restoreNonce, onContextLost, onContextRestored, onHealthy }: {
  items: EquipmentInstance[];
  shadowKey: string;
  contextLost: boolean;
  restoreNonce: number;
  onContextLost: () => void;
  onContextRestored: () => void;
  onHealthy: () => void;
}) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const shadowFrames = useRef(240);
  const healthyFrames = useRef(0);
  const errorCheckDue = useRef(false);
  const gate = useMemo(() => programGate(gl), [gl]);
  const healthyNotified = useRef(false);
  const graphics = useGraphics(s => s.options);
  useEffect(() => {
    viewerStatus.active = true;
    viewerStatus.contextLost = false;
    viewerStatus.fps = 0;
    perf.t = 0; perf.n = 0;
    const canvas = gl.domElement;
    const handleLost = (event: Event) => {
      event.preventDefault();
      viewerStatus.contextLost = true;
      onContextLost();
    };
    const handleRestored = () => {
      viewerStatus.contextLost = false;
      viewerStatus.contextRestores++;
      gl.shadowMap.needsUpdate = true;
      onContextRestored();
    };
    canvas.addEventListener('webglcontextlost', handleLost, false);
    canvas.addEventListener('webglcontextrestored', handleRestored, false);
    return () => {
      canvas.removeEventListener('webglcontextlost', handleLost, false);
      canvas.removeEventListener('webglcontextrestored', handleRestored, false);
      viewerStatus.active = false;
      viewerStatus.contextLost = false;
      viewerStatus.suspended=false;viewerStatus.suspendReason='';
    };
  }, [gl, onContextLost, onContextRestored]);
  // Before the first frame, so that the scene's programs are made for the environment they will be drawn with.
  useLayoutEffect(() => {
    if (contextLost) return;
    const ctx = gl.getContext();
    if (!ctx || ctx.isContextLost()) return;
    // A restored context has none of its programs: what was linked is not any more.
    programGate(gl).reset();
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    // The environment filter has programs of its own — with the shaders new to the machine, about a second of the first
    // opening on a desktop GPU. They are linked first, in one go with the scene's and the passes': the filter is run once
    // drawing nothing, and its target stands in for the real one while the GPU links. A program asks for a filtered
    // environment, not for one in particular, so the ones linked against the stand-in are the ones the real one needs.
    const filter = () => { const made = pmrem.fromScene(room, 0.04); scene.environment = made.texture; return made; };
    let standIn: THREE.WebGLRenderTarget | null = null;
    let target: THREE.WebGLRenderTarget | null = null;
    let alive = true;
    linkBefore(gl, () => { standIn = filter(); }, () => {
      // The view may have closed while the GPU was linking.
      if (!alive) return;
      target = filter();
      standIn?.dispose();
      standIn = null;
    });
    scene.environmentIntensity = 0.55;
    scene.background = new THREE.Color('#0a0d11');
    gl.toneMapping = THREE.NoToneMapping;
    gl.info.autoReset = false;
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    shadowFrames.current = Math.max(shadowFrames.current, 90);
    try {
      const ext = ctx.getExtension('WEBGL_debug_renderer_info');
      viewerStatus.renderer = ext ? String(ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(ctx.getParameter(ctx.RENDERER));
    } catch {
      /* ignore */
    }
    return () => {
      alive = false;
      target?.dispose();
      standIn?.dispose();
      room.dispose();
      pmrem.dispose();
      scene.environment = null;
    };
  }, [gl, scene, contextLost, restoreNonce]);
  useEffect(() => {
    gl.shadowMap.needsUpdate = true;
    shadowFrames.current = Math.max(shadowFrames.current, 90);
  }, [gl, items, graphics, shadowKey]);
  // Counted per frame drawn (the gate's framesDrawn; the draw itself is at priority 1), not per animation frame: with a GPU
  // that is behind, animation frames go by in which nothing is drawn, and those are not frames of the view.
  const counted = useRef(gate.framesDrawn);
  const drawnAt = useRef(0);
  useFrame((state, dt) => {
    const ctx = state.gl.getContext();
    if (ctx.isContextLost()) return;
    const drawn = gate.framesDrawn;
    if (drawn === counted.current) return;
    counted.current = drawn;
    if (!healthyNotified.current && ++healthyFrames.current >= 30) {
      healthyNotified.current = true;
      onHealthy();
    }
    // For the next frame drawn: every 15th of the first 90, and whenever a model is still loading.
    if (shadowFrames.current > 0 && (shadowFrames.current-- % 15 === 0 || viewerStatus.glbPending > 0)) state.gl.shadowMap.needsUpdate = true;
    viewerStatus.frames++;
    const now = performance.now();
    perf.t += drawnAt.current ? (now - drawnAt.current) / 1000 : dt;
    drawnAt.current = now;
    perf.n++;
    if (perf.t >= 1) {
      viewerStatus.fps = Math.round((perf.n / perf.t) * 10) / 10;
      perf.t = 0;
      perf.n = 0;
    }
    viewerStatus.drawCalls = state.gl.info.render.calls;
    viewerStatus.triangles = state.gl.info.render.triangles;
    if (viewerStatus.frames % 120 === 30) errorCheckDue.current = true;
  }, 2);
  useFrame(() => {
    if (!errorCheckDue.current || !gate.gpuIdle()) return;
    // getError() is answered once the GPU has done everything it was given. It is asked for only when there is nothing:
    // behind a frame that takes seconds (software rendering), it held the page for that long.
    errorCheckDue.current = false;
    const err = gl.getContext().getError();
    if (err && !viewerStatus.glError) viewerStatus.glError = err;
  }, -1);
  return null;
}
const perf = { t: 0, n: 0 };
const ALL_NATIVE_RACKS: string[] = [];

function NativePreparationGate({ ready }: { ready: () => void }) {
  const frames = useRef(0);
  useFrame(() => {
    if (viewerStatus.glbPending > 0) { frames.current = 0; return; }
    if (++frames.current === 3) ready();
  });
  return null;
}

function ApiBridge({ onReady, rig, exportRoot, project, hallId, getPorts, prepareNative, finishNative, setPackingGlb }: { setPackingGlb: (busy: boolean) => void; getPorts: () => ReturnType<typeof nativePortMap>; onReady?: (api: ViewerApi) => void; rig: React.MutableRefObject<RigHandle | null>; exportRoot: React.RefObject<THREE.Group | null>; project: Project; hallId: string; prepareNative: (preview: string, containment?: 'as-designed' | 'none',blanking?:boolean) => Promise<void>; finishNative: () => void }) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const quality = useGraphics(s => s.options);
  const context = useRef({ project, hallId, quality, getPorts });
  context.current = { project, hallId, quality, getPorts };
  // Stable API object: consumers commonly pass an inline onReady that stores the api in state; handing
  // back the same object keeps that a no-op update instead of an effect ⇄ render loop.
  const api = useMemo<ViewerApi>(
    () => ({
      screenshot: () => gl.domElement.toDataURL('image/png'),
      exportGlb: async (options = {}) => {
        const captured = context.current;
        const containmentMode = options.analysis?.containment ?? options.containment ?? 'as-designed';
        if (options.native) await prepareNative(gl.domElement.toDataURL('image/png'), containmentMode,options.blanking);
        try {
        const current = exportRoot.current;
        if (!current || !(camera instanceof THREE.PerspectiveCamera)) throw new Error('scene not ready');
        if (captured.project !== context.current.project || captured.hallId !== context.current.hallId) throw new Error('Project changed while preparing the scene.');
        const { project, hallId } = captured, quality = options.native ? { ...captured.quality, detailed: true } : captured.quality, hall = project.halls.find(h => h.id === hallId);
        if (!hall) throw new Error('Scene hall is missing');
        const position = camera.getWorldPosition(new THREE.Vector3()), target = camera.getWorldDirection(new THREE.Vector3()).add(position);
        const sourceCamera = { position: position.toArray(), target: target.toArray(), up: new THREE.Vector3(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion())).toArray(), verticalFovDeg: camera.fov, nearM: camera.near, farM: camera.far };
        const aisleHints = project.containments.filter(c => c.hallId === hallId);
        const containments = containmentMode === 'none' ? [] : aisleHints;
        const nativeViews = options.native ? nativeInteriorViews(current,sourceCamera,hall,containments,aisleHints) : undefined;
        const aidcReview = projectReviewRecipe(nativeViews?.camera ?? sourceCamera, gl.domElement.width, gl.domElement.height, quality, gl.getPixelRatio(), { id: project.id, hallId, hallName: hall.name, revision: project.updatedAt, bounds: { width: hall.width, depth: hall.depth, height: hall.clearHeight } });
        if (nativeViews) aidcReview.views = nativeViews.views;
        // The snapshot is independent of further frames. In software WebGL a
        // continuously redrawn hall can starve the large GLB Blob reads.
        setPackingGlb(true);
        const buffer = await exportSceneGlb(current, { aidcReview, ...(options.native ? { aidcReflectionVolumes:nativeReflectionVolumes(current,hall,containments), aidcNativeView: { schema: 'aidc.native-scene/1', interior: true, sourceCamera, selection:nativeViews!.selection, aisleId:nativeViews!.aisleId, focusId:nativeViews!.focusId }, ...(options.analysis ? { aidcAnalysisContext: options.analysis } : {}) } : {}) }, { interior: options.native, ports:options.native?context.current.getPorts():undefined });
        if (captured.project !== context.current.project || captured.hallId !== context.current.hallId) throw new Error('Project changed while exporting the scene.');
        return buffer;
        } finally { setPackingGlb(false); if (options.native) finishNative(); }
      },
      focusEquipment: (id,view) => rig.current?.focus(id,view),
      // S4 fly camera
      flyTo: (pose, dur) => rig.current?.flyTo(pose, dur),
      getCameraPose: () => rig.current?.getPose() ?? { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 },
    }),
    [gl, camera, rig, exportRoot, prepareNative, finishNative, setPackingGlb],
  );
  const notified = useRef<{ api: ViewerApi; cb: ((a: ViewerApi) => void) | undefined } | null>(null);
  useEffect(() => {
    if (!onReady) return;
    // notify once per api instance (a new inline callback with the same api does not re-notify)
    if (notified.current?.api === api) return;
    notified.current = { api, cb: onReady };
    onReady(api);
  }, [api, onReady]);
  return null;
}

function LegendView({ legend, thermal, airPaths }: { legend: Legend; thermal: [number, number] | null; airPaths: boolean }) {
  const t = useT();
  const box: React.CSSProperties = {
    background: 'var(--floating-bg)',
    border: '1px solid var(--border-strong)',
    borderRadius: 'var(--radius)',
    padding: '8px 10px',
    color: 'var(--text-primary)',
    font: '12px/1.3 system-ui, sans-serif',
    minWidth: 180,
  };
  if (legend.kind === 'none' && !thermal && !airPaths) return null;
  return (
    <div style={{ position: 'absolute', left: 12, bottom: 12, display: 'flex', flexDirection: 'column', gap: 8, pointerEvents: 'none' }}>
      {legend.kind === 'ramp' && (
        <div style={box}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>
            {legend.title} ({legend.unit})
          </div>
          <div style={{ height: 10, borderRadius: 3, background: legend.gradient }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', opacity: 0.8, marginTop: 2 }}>
            <span>{legend.min.toFixed(0)}</span>
            <span>{((legend.min + legend.max) / 2).toFixed(0)}</span>
            <span>{legend.max.toFixed(0)}</span>
          </div>
        </div>
      )}
      {legend.kind === 'swatches' && (
        <div style={box}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>{legend.title}</div>
          {legend.entries.map((e) => (
            <div key={e.label} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: e.color, display: 'inline-block' }} />
              {e.label}
            </div>
          ))}
        </div>
      )}
      {thermal && (
        <div style={box}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>{t('shell.viewer.legend.airTempCfd')}</div>
          <div style={{ height: 10, borderRadius: 3, background: cfdGradientCss() }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', opacity: 0.8, marginTop: 2 }}>
            <span>{thermal[0].toFixed(0)}</span>
            <span>{((thermal[0] + thermal[1]) / 2).toFixed(0)}</span>
            <span>{thermal[1].toFixed(0)}</span>
          </div>
        </div>
      )}
      {airPaths && (
        <div style={box}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>{t('shell.viewer.legend.airPath')}</div>
          {[
            [t('shell.viewer.legend.supplyAir'), AIR_PATH_COLORS.supply],
            [t('shell.viewer.legend.returnAir'), AIR_PATH_COLORS.return],
            [t('shell.viewer.legend.exhaustRise'), AIR_PATH_COLORS.exhaust],
          ].map(([label, color]) => (
            <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 16, height: 3, borderRadius: 2, background: color, display: 'inline-block' }} />
              {label}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const EMPTY_RUNS: CableRun[] = [];

export function Viewer3D(props: Viewer3DProps): JSX.Element {
  const { project, hallId, analysis, field, fieldAnchor, airReturnMode, overlays, colorMode, rackValues, rackValueRange, selection, onSelect, editMode, onMoveEquipment, cameraPreset, cameraNonce, cameraMode, showStats, onReady } = props;
  const t = useT();
  const playback = useFlowPlayback(s => s.options);
  const hydraulicStudy = useHydraulics(useShallow((s) => ({
    overlay: s.overlay, status: s.status, source: s.source, sourceHallId: s.sourceHallId, result: s.result, colorMode: s.colorMode,
  })));
  const hydraulicResult=hydraulicStudy.overlay&&hydraulicStudy.status==='done'&&isDesignOf(project,hydraulicStudy.source)&&hydraulicStudy.sourceHallId===hallId?hydraulicStudy.result:null;
  const hall = project.halls.find((h) => h.id === hallId) ?? project.halls[0];
  const [packingGlb, setPackingGlb] = useState(false);
  const [preparingNative, setPreparingNative] = useState(false);
  const selectedWorkload=useWorkloadNav(s=>s.projectId===project.id?s.selectedId:'');
  const replay=useMemo(()=>overlays.rackDemo?rackReplay(analysis,selectedWorkload):undefined,[analysis,selectedWorkload,overlays.rackDemo]);
  const [fullDetail,setFullDetail]=useState(false);
  const [cableRole,setCableRole]=useState<CableVisualKind>();
  const [cableColorMode,setCableColorMode]=useState<"purpose" | "jacket">("purpose");
  const libraryVersion=useApp(state=>state.libraryVersion);
  const catalogKey = useMemo(() => ({ libraryVersion, ext: project.catalogExtensions }), [libraryVersion, project.catalogExtensions]);
  const cableTypes=useMemo(()=>resolveCatalog(project,libraryCache).cables,[project.cableExtensions,libraryVersion]);
  const palette = useMemo(() => cableAppearance(project, hall?.id), [project.cableColorCodes, project.halls, hall?.id]);
  const purposeColors=preparingNative||cableColorMode==="jacket"?undefined:palette;
  const items = useMemo(() => project.equipment.filter((e) => e.hallId === hall?.id), [project.equipment, hall?.id]);
  const hallContainments = useMemo(() => project.containments.filter((c) => c.hallId === hall?.id), [project.containments, hall?.id]);
  const largeHall=items.length>=1000,compact=largeHall&&!fullDetail&&!preparingNative;
  // r4 A1 (spec S1): one geometry source — the hall shell, containment, trays / busways / pipes, power plane and sleeves draw these prims
  const hallPrims = useMemo(() => (hall ? buildHallPrims(project, analysis ?? null, { hallId: hall.id, detail: compact?'hall':'pod' }) : null), [project, analysis, hall?.id,compact]);
  const directHoseCdus = useMemo(() => new Set(hallPrims?.pipes?.runs.flatMap(run => run.cduPort ? run.cduIds : [])), [hallPrims]);
  const getNativePorts = ()=>{
    const hydraulic=useHydraulics.getState(), energy=useEnergy.getState();
    const valid=(study:typeof hydraulic|typeof energy)=>study.status==='done'&&study.sourceLibrary===libraryVersion&&isDesignOf(project,study.source);
    return nativePortMap(project,analysis,hallId,hallPrims?.pipes?.runs??[],t,
      valid(hydraulic)?hydraulic.result:null,valid(energy)?energy.result:null);
  };
  const [choice, setChoice] = useState<PortChoice>();
  const closePort = useCallback(() => setChoice(undefined), []);
  const choosePort = (port: PortChoice) => {
    if (selection.length !== 1 || selection[0] !== port.equipmentId) onSelect(port.equipmentId, false);
    setChoice(port);
  };
  const inspectable = !editMode && !preparingNative && !compact;
  const selected = inspectable && selection.length === 1 ? items.find(item => item.id === selection[0]) : undefined;
  useEffect(() => {
    if (choice && choice.equipmentId !== selected?.id) closePort();
  }, [choice, selected, closePort]);
  const coolantPorts = useMemo(() => inspectable ? cduSockets(items, hallPrims?.pipes?.runs ?? []) : [],
    [items, hallPrims, inspectable, catalogKey]);
  const rack = useMemo(() => {
    const item = selected && findCatalogItem(selected.catalogId);
    if (selected && item?.category.endsWith('-rack')) return rackInspection(selected, item, analysis);
  }, [selected, analysis, catalogKey]);
  const sockets = rack?.sockets ?? coolantPorts.filter(port => port.equipmentId === selected?.id);
  const active = choice && choice.equipmentId === selected?.id ? sockets.find(s => s.key === choice.key) : undefined;
  const inspectedCable = active && 'lanes' in active ? choice?.cableKey : undefined;
  const cableKey=inspectedCable??props.focusedCableKey;
  const showCables=overlays.cables||!!inspectedCable||preparingNative;
  // The simplified view still needs the per-rack guide and power box locations.
  const needsPod=showCables||!!hydraulicResult;
  const cableScene=useMemo(()=>needsPod&&hall&&hallPrims?.detail==='hall'
    ?buildHallPrims(project,analysis??null,{hallId:hall.id,detail:'pod'}):hallPrims,[needsPod,hallPrims,hall,project,analysis]);
  const cableRows=useMemo(()=>analysis&&showCables ? cableViewRows(project,analysis) : [],[showCables,project,analysis]);
  const focusedRow=useMemo(()=>cableKey ? cableRows.find(row=>row.state==='active'&&row.connectionKey===cableKey) : undefined,[cableKey,cableRows]);
  const {highlights,localEquipment}=useMemo(()=>{
    const localEquipment=new Map(items.map(item=>[item.id,item]));
    const examples=new Map<CableVisualKind,{ row:CablePlanRow; distance:number }>();
    for(const row of cableRows) {
      if(row.state!=='active')continue;
      const from=localEquipment.get(row.fromEndpoint.equipmentId),to=localEquipment.get(row.toEndpoint.equipmentId);
      if(!from||!to)continue;
      const role=cableVisualKind(row.fabric,row.fabricKey,project.network.scaleOut.fabric);
      const distance=(from.position.x-to.position.x)**2+(from.position.y-to.position.y)**2;
      const previous=examples.get(role);
      // A separated pair keeps both end labels readable in a hall view.
      if(!previous||distance>previous.distance)examples.set(role,{row,distance});
    }
    return {highlights:new Map([...examples].map(([role,example])=>[role,example.row])),localEquipment};
  },[items,cableRows,project.network.scaleOut.fabric]);
  const focusPoints=useMemo(()=>{
    if(!focusedRow||!hall||!analysis)return;
    const view=rackCableGroups(project,analysis,hall.id,{connectionKey:focusedRow.connectionKey,detail:true,portsOnly:true});
    return new Map(view.groups.map(group=>[JSON.stringify([group.rackId,group.port]),group.points[0]]));
  },[focusedRow,hall,project,analysis]);
  const roleName=(role:CableVisualKind)=>palette[role].meaning||t(palette[role].label);
  const highlightRole=!preparingNative&&!focusedRow&&cableRole&&highlights.has(cableRole)?cableRole:undefined;
  const labelRow=preparingNative?undefined:focusedRow??(highlightRole&&highlights.get(highlightRole))??undefined;
  const labelRole=labelRow&&cableVisualKind(labelRow.fabric,labelRow.fabricKey,project.network.scaleOut.fabric);
  const cableHighlights=useMemo(()=>Object.fromEntries([...highlights].map(([role,row])=>[
    role,{label:palette[role].meaning||t(palette[role].label),ends:cableEndLabels(row,localEquipment)},
  ])),[highlights,localEquipment,palette,t]);
  const connected = useMemo(() => {
    if (!hall || !analysis || !focusedRow) return;
    const route = connectedRackCable(project,analysis,hall,focusedRow,cableScene);
    if (route) return {...route,key:focusedRow.connectionKey,kind:cableVisualKind(focusedRow.fabric,focusedRow.fabricKey,project.network.scaleOut.fabric),color:cableJacket(cableTypes.get(focusedRow.cableTypeId)).color};
  }, [project,analysis,hall,focusedRow,cableTypes,cableScene]);
  const needsRaster = !!field && !field.solid;

  // field buffers/textures persist across solver snapshots with the same grid (updated in place)
  const prevField = useRef<PreparedField | null>(null);
  const prepared = useMemo(
    () => {
      if (!field || !hall) return null;
      // superseded fields are disposed in an effect (after commit), never synchronously during render
      const pf = prepareField(field, fieldAnchor, project, hall.id, prevField.current);
      return pf;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [field, fieldAnchor?.x, fieldAnchor?.y, hall?.id, needsRaster ? project.equipment : null],
  );
  useEffect(() => {
    // the committed field is the live one; anything else previously prepared (including a discarded render) is released
    const keep = prepared ?? null;
    const stale = prevField.current !== keep ? prevField.current : null;
    prevField.current = keep;
    stale?.dispose();
  }, [prepared]);
  useEffect(
    () => () => {
      prevField.current?.dispose();
      prevField.current = null;
    },
    [],
  );
  const fieldVersion = prepared?.version ?? -1;
  const clipRect = useMemo<[number, number, number, number]>(() => [0, 0, hall?.width ?? 0, hall?.depth ?? 0], [hall?.width, hall?.depth]);

  const { colors, legend } = useMemo(
    () => computeColors(colorMode, items, rackValues, rackValueRange, prepared, t),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [colorMode, items, rackValues, rackValueRange, prepared, fieldVersion, catalogKey, t],
  );

  const rig = useRef<RigHandle | null>(null);
  const exportRoot = useRef<THREE.Group>(null);
  const [nativeContainment, setNativeContainment] = useState(true);
  const [nativeBlanking,setNativeBlanking]=useState<boolean|undefined>(undefined);
  const [nativePreview, setNativePreview] = useState('');
  const nativePreparation = useRef<{ resolve: () => void; reject: (error: Error) => void } | null>(null);
  const preparationTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prepareNative = useCallback((preview: string, containment: 'as-designed' | 'none' = 'as-designed',blanking?:boolean) => new Promise<void>((resolve, reject) => {
    if (nativePreparation.current) { reject(new Error('A native snapshot is already being prepared.')); return; }
    nativePreparation.current = { resolve, reject }; setNativePreview(preview); setNativeContainment(containment !== 'none');setNativeBlanking(blanking); setPreparingNative(true);
    preparationTimeout.current = setTimeout(() => {
      nativePreparation.current?.reject(new Error('Detailed scene preparation timed out.'));
      nativePreparation.current = null; setNativePreview(''); setPreparingNative(false);
    }, 30000);
  }), []);
  const finishNative = useCallback(() => { if (preparationTimeout.current) clearTimeout(preparationTimeout.current); nativePreparation.current = null; setNativePreview(''); setPreparingNative(false); }, []);
  const nativeReady = useCallback(() => { if (preparationTimeout.current) clearTimeout(preparationTimeout.current); nativePreparation.current?.resolve(); }, []);
  useEffect(() => () => { if (preparationTimeout.current) clearTimeout(preparationTimeout.current); nativePreparation.current?.reject(new Error('The viewer was closed.')); nativePreparation.current = null; }, []);
  const [blockedCables,setBlockedCables]=useState(0);
  const [traySupport,setTraySupport]=useState<import('./geometry/traySupport.ts').SupportReport>();
  const [rackCableSummary,setRackCableSummary]=useState<RackCableSummary>({groups:0,unknown:0,omitted:0});
  const graphics = useGraphics(s => s.options);
  const maxDpr = compact?1:graphicsDpr(graphics, typeof window !== 'undefined' ? window.devicePixelRatio : 1);
  const minDpr = Math.max(.5, maxDpr * .6);
  const [dpr, setDpr] = useState(maxDpr);
  useEffect(() => setDpr(maxDpr), [maxDpr, graphics]);
  const flags = (typeof window !== 'undefined' && window.__AIDC_VIEWER_FLAGS) || {};
  // 0 = full post-processing, 1 = without AO, 2 = plain render (automatic fallback on black frames)
  const [fxLevel, setFxLevel] = useState(() => (flags.postfx === false ? 2 : flags.ao === false ? 1 : 0));
  const [contextLost, setContextLost] = useState(false);
  const [restoreNonce, setRestoreNonce] = useState(0);
  const [canvasKey, setCanvasKey] = useState(0);
  const [recoveryAttempts, setRecoveryAttempts] = useState(0);
  const handleContextLost = useCallback(() => setContextLost(true), []);
  const handleContextRestored = useCallback(() => {
    setContextLost(false);
    setRecoveryAttempts(0);
    setRestoreNonce((n) => n + 1);
  }, []);
  const handleHealthy = useCallback(() => setRecoveryAttempts(0), []);
  useEffect(() => {
    if (!contextLost || recoveryAttempts >= 2) return;
    const timer = window.setTimeout(() => {
      setRecoveryAttempts((n) => n + 1);
      setContextLost(false);
      setCanvasKey((k) => k + 1);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [contextLost, recoveryAttempts]);
  viewerStatus.fxLevel = compact?2:fxLevel;
  viewerStatus.dpr = dpr;
  viewerStatus.quality = graphics.preset;
  // r4 QA view2d: pause the 3D render loop while the 2D pane in Split is being panned / zoomed (view2d/FrameGate3D.tsx)
  const gesture2d = useGesture2D();
  const pageActivity=usePreviewActivity();
  const pauseReason:PreviewPauseReason|null=preparingNative?null:pageActivity==='hidden'?'hidden':props.nativeActive&&pageActivity==='unfocused'?'native':null;
  const [settledPause,setSettledPause]=useState<PreviewPauseReason|null>(null);
  useEffect(()=>setSettledPause(null),[pauseReason]);
  // A hidden document may receive no animation frames. Settle visible native handoffs
  // before freezing; hidden documents resume and restore their scene when shown.
  const suspended=packingGlb||!preparingNative&&(gesture2d||pauseReason==='hidden'||!!pauseReason&&settledPause===pauseReason);
  viewerStatus.suspended=suspended;viewerStatus.suspendReason=packingGlb?'export':suspended?(gesture2d?'gesture2d':pauseReason??''):'';
  if(suspended)viewerStatus.fps=0;

  // r4: one tooltip builder for the 3D view and the 2D view (view2d/equipmentTooltip.ts)
  const tooltip = (e: EquipmentInstance, item: CatalogItem) =>
    equipmentTooltip(t, e, item, { inletC: prepared && RACK_CATS.has(item.category) ? rackInletTemp(prepared, e, item) : undefined, value: rackValues?.[e.id], roleLabel: (r) => roleLabel(t, r), num: fmtNum });

  const runs = useMemo(()=>analysis&&showCables?cableViewRuns(project,analysis,'all',preparingNative?undefined:cableKey):EMPTY_RUNS,[project,analysis,cableKey,preparingNative,showCables]);
  const interRackRuns=useMemo(()=>runs.filter(run=>run.fromId!==run.toId),[runs]);
  const trayManagers=useMemo(()=>hall&&analysis&&interRackRuns.length>0
    ?rackCableGroups(project,analysis,hall.id,{detail:true,portsOnly:true,limit:65536}).groups:undefined,
    [hall,project,analysis,interRackRuns]);
  // The lightweight overview only draws route lines. Defer individual
  // jacket separation until inspection, detailed graphics or native export.
  const cableLinesOnly=!preparingNative&&!focusedRow&&!selection.length&&!graphics.detailed;
  const trayPlan=useMemo(()=>hall&&interRackRuns.length?trayCableRoutePaths(hall,items,interRackRuns,project.trays,
    {allEquipment:project.equipment,trunkSleeves:analysis?.network.penetrations,containments:project.containments},
    cableScene?.pipes,cableScene?.prims,cableLinesOnly?undefined:trayManagers,project.cablePlanning?.diameterMmByType):undefined,[hall,items,interRackRuns,project,analysis,cableScene,cableLinesOnly,trayManagers]);
  const combinedPenetrations = useMemo(() => [
    ...(overlays.powerPaths ? analysis?.power.penetrations ?? [] : []),
    ...(overlays.cables ? analysis?.network.penetrations ?? [] : []),
  ], [overlays.powerPaths, overlays.cables, analysis?.power.penetrations, analysis?.network.penetrations]);


  if (!hall) return <div style={{ color: 'var(--text-secondary)', padding: 16 }}>{t('shell.viewer.noHall')}</div>;
  const thermalOn = !!prepared && overlays.thermal.mode !== 'off';
  const clip = clipRect;
  const returnMode = airReturnMode ?? (hall.ceilingPlenumHeight > 0 ? 'plenum' : 'top');

  const shadowKey = `${hall?.id ?? ''}:${hall?.width ?? 0}x${hall?.depth ?? 0}x${hall?.clearHeight ?? 0}:${compact ? 1 : 0}:${overlays.trays ? 1 : 0}:${overlays.cables ? 1 : 0}:${overlays.ceiling ? 1 : 0}:${overlays.containment ? 1 : 0}:${libraryVersion}:${project.catalogExtensions?.length ?? 0}`;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', background: '#0a0d11', overflow: 'hidden' }}>
      <Canvas
        key={canvasKey}
        events={viewerPointerEvents}
        frameloop={suspended || contextLost ? 'never' : 'always'}
        shadows={{ enabled: !compact&&graphics.shadows > 0, type: THREE.PCFShadowMap }}
        dpr={dpr}
        gl={createViewerRenderer}
        camera={{ fov: 45, near: 0.05, far: 3000, position: [-10, 30, 10] }}
        onPointerMissed={(e) => {
          if (e.button === 0) { closePort(); onSelect(null, false); }
        }}
      >
        {graphics.adaptive && !compact && !suspended && !preparingNative && <PerformanceMonitor key={maxDpr} onDecline={() => setDpr(d => Math.max(minDpr, d - .125))} onIncline={() => setDpr(d => Math.min(maxDpr, d + .125))} />}
        <SceneSetup items={items} shadowKey={shadowKey} contextLost={contextLost} restoreNonce={restoreNonce} onContextLost={handleContextLost} onContextRestored={handleContextRestored} onHealthy={handleHealthy} />
        <HallLights hall={hall} items={items} />
        {!preparingNative&&rackLightingEnabled(overlays)&&<RackLighting items={items} project={project}/>}
        <RackReplayContext.Provider value={preparingNative?undefined:replay}>
        {replay&&!preparingNative&&<RackDemoClock/>}
        <GraphicsDetailOverride.Provider value={preparingNative ? true : null}>
        <group ref={exportRoot} visible={!preparingNative} name="aidc-hall" userData={{aidcCableColors:{hallId:hall.id,codes:palette},aidcCableHighlights:cableHighlights}}>
          <HallShell hall={hall} overlays={overlays} prims={hallPrims} />
          <EquipmentLayer hall={hall} project={project} catalogKey={catalogKey} statusLeds={overlays.equipmentLeds} animateStatusLeds={!preparingNative} directHoseCdus={directHoseCdus} items={items} analysis={analysis} colors={colors} selection={selection} compact={compact} adaptiveDetail={!preparingNative} editMode={!!editMode} onSelect={onSelect} coolantPorts={coolantPorts} onPort={inspectable ? choosePort : undefined} onFocusEquipment={props.onFocusEquipment} onMoveEquipment={onMoveEquipment} tooltip={tooltip} palette={palette} blankingOverride={preparingNative?(nativeBlanking??props.blankingOverride):props.blankingOverride} />
          {(preparingNative ? nativeContainment : overlays.containment) && <Containments hall={hall} prims={hallPrims} />}
          {overlays.airPaths && <AirPathOverlay hall={hall} items={items} containments={hallContainments} returnMode={returnMode} catalogKey={catalogKey} />}
          {(overlays.trays || preparingNative) && <group visible={overlays.trays} userData={{aidcInterior:"detail"}}><Trays onSupport={setTraySupport} plan={cableLinesOnly?undefined:trayPlan} hall={hall} prims={cableScene} project={project} rods={overlays.ceiling || preparingNative} hidePipes={!!hydraulicResult&&!preparingNative}/></group>}
          {hydraulicResult&&cableScene&&!preparingNative&&<HydraulicOverlay result={hydraulicResult} mode={hydraulicStudy.colorMode} prims={cableScene.prims}/>}
          {showCables && <group visible={overlays.cables||!!inspectedCable} userData={{aidcInterior:"detail"}}>
          {runs.length > 0 && <CableRuns onBlocked={setBlockedCables} scaleOutFabric={project.network.scaleOut.fabric} hall={hall} items={items}
            plan={connected&&!preparingNative?undefined:trayPlan} runs={connected&&!preparingNative?EMPTY_RUNS:interRackRuns} lineMode={cableLinesOnly}
            trays={project.trays} pipes={cableScene?.pipes} prims={cableScene?.prims} allEquipment={project.equipment} sleeves={analysis?.network.penetrations} containments={project.containments}
            cables={cableTypes} highlightedRole={highlightRole} purposeColors={purposeColors} />}
          {labelRow&&labelRole&&<CableEndLabels ends={cableEndLabels(labelRow,localEquipment,focusPoints)} role={roleName(labelRole)} color={palette[labelRole].color}/>}

          {analysis&&<RackPortHardware managers={trayManagers} project={project} analysis={analysis} hallId={hall.id} connectionKey={preparingNative?undefined:cableKey}/>}
          {analysis&&<RackCableDrops trayPlan={trayPlan} scene={cableScene} project={project} analysis={analysis} connectionKey={preparingNative?undefined:cableKey} rackIds={preparingNative?ALL_NATIVE_RACKS:selection} hall={hall} onSummary={setRackCableSummary} physicalOverview={preparingNative} connected={preparingNative?undefined:connected} highlightedRole={highlightRole} purposeColors={purposeColors}/>}
          </group>}
          {overlays.powerPaths && <PowerPathOverlay showLabels={overlays.labels} hall={hall} project={project} prims={hallPrims} paths={analysis?.power.paths} rooms={analysis?.power.rooms} scenario={props.powerScenario} highlightIds={props.powerHighlightIds} />}
          {(overlays.powerPaths || overlays.cables) && (
            <Penetrations hall={hall} prims={hallPrims} penetrations={combinedPenetrations} pathways={overlays.cables && (!focusedRow || focusedRow.tier==='inter-hall') ? analysis?.network.interHallPathways : undefined} />
          )}
        </group>
        </GraphicsDetailOverride.Provider>
        </RackReplayContext.Provider>
        {!!coolantPorts.length && <CduTargets sockets={coolantPorts} choose={choosePort} />}
        {selected && active && <SocketMarker equipment={selected} socket={active} />}
        {preparingNative && <NativePreparationGate ready={nativeReady} />}
        <RackDeviceHighlight project={project} analysis={analysis} selection={selection} hallId={hall.id}/>
        <CutPlane3D hall={hall} />
        <FrameGate3D />
        <PreviewIdleGate reason={pauseReason==='native'?pauseReason:null} ready={setSettledPause}/>
        {prepared && (overlays.thermal.mode === 'slice' || overlays.thermal.mode === 'both') && (
          <ThermalSlice field={prepared} axis={overlays.thermal.axis} position={overlays.thermal.position} opacity={overlays.thermal.opacity} rangeC={overlays.thermal.rangeC} clip={clip} version={fieldVersion} />
        )}
        {prepared && (overlays.thermal.mode === 'volume' || overlays.thermal.mode === 'both') && <ThermalVolume field={prepared} rangeC={overlays.thermal.rangeC} opacity={overlays.thermal.opacity} clip={clip} version={fieldVersion} />}
        {prepared && overlays.heatmapFloor && <FloorHeatmap field={prepared} rangeC={overlays.thermal.rangeC} clip={clip} version={fieldVersion} />}
        {prepared && overlays.airflow && prepared.vel && <Airflow field={prepared} rangeC={overlays.thermal.rangeC} clip={clip} version={fieldVersion} count={playback.count} speed={playback.speed} paused={playback.paused} />}
        {overlays.labels && <Labels hall={hall} items={items} selection={props.selection} catalogKey={catalogKey} />}
        <CameraRig hall={hall} project={project} preset={cameraPreset ?? 'iso'} nonce={cameraNonce} rigRef={rig} mode={cameraMode ?? 'orbit'} persistView={props.persistCamera} obstacles={{ prims: hallPrims, containment: overlays.containment }} />
        {!contextLost && (!compact&&fxLevel < 2 ? (
          <PostFX key={restoreNonce} ao={graphics.ao && fxLevel === 0} detailed={graphics.detailed} nanGuard={flags.nanGuard !== false} aoHalfRes={flags.aoHalfRes ?? !graphics.detailed} onBlackFrame={flags.autoFallback === false ? undefined : () => setFxLevel((l) => Math.min(2, l + 1))} />
        ) : (
          <PlainRender />
        ))}
        <ApiBridge setPackingGlb={setPackingGlb} getPorts={getNativePorts} onReady={onReady} rig={rig} exportRoot={exportRoot} project={project} hallId={hall.id} prepareNative={prepareNative} finishNative={finishNative} />
        {showStats && <Stats />}
      </Canvas>
      {contextLost && (
        <div role="status" style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, background: 'rgba(10, 13, 17, 0.88)', color: 'var(--text-primary)', zIndex: 4, padding: 24, textAlign: 'center' }}>
          <span>{t(recoveryAttempts < 2 ? 'shell.viewport.restoring' : 'shell.viewport.contextLost')}</span>
          {recoveryAttempts >= 2 && (
            <button className="btn sm" onClick={() => { setRecoveryAttempts(0); setContextLost(false); setCanvasKey((k) => k + 1); }}>
              {t('shell.viewport.retry')}
            </button>
          )}
        </div>
      )}
      {largeHall&&!preparingNative&&<button className="btn sm" style={{position:'absolute',top:12,right:12}} onClick={()=>setFullDetail(v=>!v)}>{t(compact?'shell.analysis.fullDetail':'shell.analysis.compact')}</button>}
      {nativePreview && <img src={nativePreview} alt="" aria-hidden="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', pointerEvents: 'none' }} />}
      {overlays.cables&&analysis&&<div className="rack-cable-status">
        <div role="status">{t('cabling.rack.scene',{n:rackCableSummary.groups})}{rackCableSummary.unknown?` · ${t('cabling.rack.unlocated',{n:rackCableSummary.unknown})}`:''}{(blockedCables||rackCableSummary.unrouted)?` · ${t('cabling.visual.unrouted',{n:blockedCables+(rackCableSummary.unrouted??0)})}`:''}{rackCableSummary.omitted?` · ${t('cabling.rack.omitted',{n:rackCableSummary.omitted})}`:''}</div>
        {overlays.trays&&traySupport&&traySupport.remaining.length>0&&
          <div role="status" title={traySupport.remaining.map(s=>s.part+' · '+s.mm+' mm').join('\n')}>
            {t('cabling.visual.checkSupports',{n:traySupport.remaining.length})} · {traySupport.remaining[0].part}
          </div>}
        <label>{t('cabling.visual.colorMode')} <select data-cable-color-mode value={cableColorMode}
          onChange={event=>setCableColorMode(event.target.value==='jacket'?'jacket':'purpose')}>
          <option value="purpose">{t('cabling.visual.purposeColors')}</option>
          <option value="jacket">{t('cabling.visual.jacketColors')}</option>
        </select></label>
        <label>{t('cabling.visual.highlightRole')} <select data-cable-role-highlight value={highlightRole??''} disabled={!!focusedRow}
          onChange={event=>setCableRole((event.target.value || undefined) as CableVisualKind | undefined)}>
          <option value="">{t('cabling.visual.allRoles')}</option>
          {[...highlights.keys()].sort().map(role=><option key={role} value={role}>{roleName(role)}</option>)}
        </select></label>
        <div className="cable-role-legend">{cableColorMode==='purpose'&&[...highlights.keys()].sort().map(role=><span key={role} data-cable-legend={role}><i style={{background:palette[role].color}}/>{roleName(role)}</span>)}</div>
        <small>{t(highlightRole?'cabling.visual.highlightHint':cableColorMode==='purpose'?'cabling.visual.purposeHint':'cabling.visual.jacketHint')}</small>
      </div>}
      {replay&&!preparingNative&&!overlays.airflow&&<RackDemoReadout replay={replay} name={project.workloads.find(w=>w.id===replay.workloadId)?.name}/>}
      {overlays.airflow && <FlowPlaybackControls ready={!!prepared?.vel} provenance={field?.provenance} converged={field?.metrics?.converged} />}
      <LegendView legend={legend} thermal={thermalOn || (overlays.airflow && prepared) || (overlays.heatmapFloor && prepared) ? overlays.thermal.rangeC : null} airPaths={!!overlays.airPaths} />
      {hydraulicResult&&!preparingNative&&<HydraulicLegend result={hydraulicResult} mode={hydraulicStudy.colorMode}/>}
      {selected && <PortInspector project={project} analysis={analysis} equipment={selected} rack={rack}
        sockets={sockets} cableKey={inspectedCable} active={active} choose={choosePort} close={closePort} />}
    </div>
  );
}
