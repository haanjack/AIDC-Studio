import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, PerformanceMonitor } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { exportSceneGlb } from './assets/exportGlb.ts';
import JSZip from 'jszip';
import { findCatalogItem, rackSlotMap, resolveCableColorCodes } from '@aidc/core';
import { rackDetailModel } from './rackDetailModel.ts';
import { ladderTrayGeometry, jacketBundleGeometry, metricSurfaceUV } from './assets/industrialGeometry.ts';
import { industrialMaterial } from './assets/surfaceMaps.ts';
import { serviceEquipmentModel, type ServiceAssetKind } from './assets/serviceEquipment.ts';
import { wireBasketGeometry } from './assets/wireBasket.ts';
import { REVIEW_VIEWS as views, reviewRecipe, type ReviewView, type ReviewCamera } from './assets/reviewRecipe.ts';
import { sceneHandoff, type ReferenceRequest } from './assets/sceneHandoff.ts';
import { ReferenceCompareControls, ReferencePlayer } from './ReferenceCompare.tsx';
import { roundedPath } from './cableGeometry.ts';
import { PostFX, PlainRender } from './PostFX.tsx';
import { GRAPHICS_PRESETS, graphicsDpr, type GraphicsPreset } from '../app/graphics.ts';
import { useT } from '../i18n/index.ts';
import { useApp } from '../store/appStore.ts';
import '../styles/theme.css';
import './assetLab.css';

const referenceCableColors = resolveCableColorCodes({ halls: [] });

function LabCamera({ view, pose, enabled = true }: { view: ReviewView; pose: React.RefObject<(() => ReviewCamera) | null>; enabled?: boolean }) {
  const camera = useThree(s => s.camera);
  const controls = useRef<OrbitControlsImpl>(null);
  useEffect(() => {
    camera.position.set(...views[view].position);
    controls.current?.target.set(...views[view].target);
    controls.current?.update();
    const read = () => ({ position: camera.position.toArray(), target: controls.current?.target.toArray() ?? [...views[view].target], verticalFovDeg: (camera as THREE.PerspectiveCamera).fov });
    pose.current = read;
    return () => { if (pose.current === read) pose.current = null; };
  }, [camera, view, pose]);
  return <OrbitControls ref={controls} makeDefault enabled={enabled} minDistance={.15} maxDistance={15} maxPolarAngle={Math.PI * .49} />;
}

function Environment({ onStats }: { onStats: (fps: number, triangles: number) => void }) {
  const { gl, scene } = useThree();
  const elapsed = useRef(0), frames = useRef(0);
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl), room = new RoomEnvironment();
    const target = pmrem.fromScene(room, .04);
    scene.environment = target.texture; scene.environmentIntensity = .65;
    gl.toneMapping = THREE.NoToneMapping;
    gl.info.autoReset = false;
    RectAreaLightUniformsLib.init();
    return () => { scene.environment = null; target.dispose(); room.dispose(); pmrem.dispose(); };
  }, [gl, scene]);
  useFrame(() => gl.info.reset(), -1);
  useFrame((_, delta) => { elapsed.current += delta; frames.current++; if (elapsed.current >= 1) { onStats(frames.current / elapsed.current, gl.info.render.triangles); elapsed.current = 0; frames.current = 0; } }, 2);
  return null;
}

function AssetRow({ detailed }: { detailed: boolean }) {
  const model = useMemo(() => {
    const item = findCatalogItem('ubb8-oam-dlc-hpr-5x');
    if (!item) throw new Error('Asset review catalog item is unavailable');
    return rackDetailModel(item, rackSlotMap(item, undefined, findCatalogItem), findCatalogItem, detailed);
  }, [detailed]);
  const tray = useMemo(() => ladderTrayGeometry({ length: 3.4, width: .45, height: .12 }, detailed), [detailed]);
  const basketPath = useMemo(() => roundedPath([
    new THREE.Vector3(1.7, 2.7, -.34), new THREE.Vector3(2.65, 2.7, -.34), new THREE.Vector3(2.65, 2.7, 1),
  ], .4), []);
  const basket = useMemo(() => wireBasketGeometry(basketPath, .3, .1, detailed), [basketPath, detailed]);
  const basketCables = useMemo(() => Array.from({ length: 5 }, (_, lane) => {
    const points = Array.from({ length: 65 }, (_, i) => {
      const u = i / 64, tangent = basketPath.getTangentAt(u), point = basketPath.getPointAt(u);
      return point.addScaledVector(new THREE.Vector3(-tangent.z, 0, tangent.x).normalize(), (lane - 2) * .035).add(new THREE.Vector3(0, .018, 0));
    });
    return jacketBundleGeometry(new THREE.CatmullRomCurve3(points), .006, detailed);
  }), [basketPath, detailed]);
  const services = useMemo(() => ([
    { kind: 'cdu' as ServiceAssetKind, dims: { w: .9, d: .8, h: 2.1 }, x: 2.5 },
    { kind: 'ups' as ServiceAssetKind, dims: { w: .65, d: .9, h: 2 }, x: 3.45 },
    { kind: 'crah' as ServiceAssetKind, dims: { w: 1.6, d: .85, h: 2.15 }, x: -2.7 },
  ]).map(asset => ({ ...asset, model: serviceEquipmentModel(asset.kind, asset.dims, detailed) })), [detailed]);
  const materials = useMemo(() => ({
    tray: industrialMaterial('galvanized', '#bac3c9', .85),
    fastener: industrialMaterial('brushed', '#bfc8cf', .9),
    support: industrialMaterial('brushed', '#84929c', .8),
    floor: industrialMaterial('epoxy', '#929a9f', .03),
  }), []);
  const cables = useMemo(() => Array.from({ length: 9 }, (_, i) => {
    const z = -.48 + i * .035;
    const path = roundedPath([new THREE.Vector3(-1.65, 2.75, z), new THREE.Vector3(1.35, 2.75, z), new THREE.Vector3(1.62, 2.75, z), new THREE.Vector3(1.62, 2.4, .24)], .16);
    return jacketBundleGeometry(path, .009, detailed);
  }), [detailed]);
  useEffect(() => () => {
    model.parts.forEach(p => { p.geometry.dispose(); (Array.isArray(p.material) ? p.material : [p.material]).forEach(m => m.dispose()); });
  }, [model]);
  useEffect(() => () => tray.forEach(p => p.geometry.dispose()), [tray]);
  useEffect(() => () => basket.forEach(p => p.geometry.dispose()), [basket]);
  useEffect(() => () => basketCables.forEach(g => g.dispose()), [basketCables]);
  useEffect(() => () => services.forEach(asset => asset.model.parts.forEach(p => {
    p.geometry.dispose(); (Array.isArray(p.material) ? p.material : [p.material]).forEach(m => m.dispose());
  })), [services]);
  useEffect(() => () => cables.forEach(g => g.dispose()), [cables]);
  useEffect(() => () => Object.values(materials).forEach(m => m.dispose()), [materials]);
  return <group name="AIDC-reference-aisle" userData={{ units: 'm', assetRevision: 1, representation: 'generic-visual-reference', cableCount: 'representative', aidcCableColors: {hallId:null,codes:referenceCableColors} }}>
    {[-1.08, -.36, .36, 1.08].map((x, rack) => <group key={rack} name={`reference-rack-${rack + 1}`} position={[x, 0, 0]} dispose={null}>
      {model.parts.map((p, i) => <mesh key={i} name={`rack-${rack + 1}-part-${i}`} geometry={p.geometry} material={p.material} castShadow={p.castShadow} receiveShadow />)}
    </group>)}
    <group position={[0, 2.7, -.34]} name="open-ladder-tray" dispose={null}>
      {tray.map(p => <mesh key={p.material} geometry={p.geometry} material={materials[p.material]} castShadow receiveShadow />)}
    </group>
    <group name="wire-basket-elbow" dispose={null}>{basket.map(p => <mesh key={p.material} geometry={p.geometry} material={materials.tray} castShadow receiveShadow />)}</group>
    {basketCables.map((geometry, i) => <mesh key={`basket-cable-${i}`} geometry={geometry} name={`basket-representative-cable-${i}`} dispose={null}><meshStandardMaterial color={referenceCableColors[i < 3 ? 'roce' : 'oob'].color} roughness={.68} /></mesh>)}
    <group name="basket-support">
      {[.52, .88].map(z => <mesh key={z} position={[2.65, 2.97, z]} material={materials.support} castShadow><cylinderGeometry args={[.005, .005, .57, 12]} /></mesh>)}
      <mesh position={[2.65, 2.685, .7]} material={materials.support} castShadow><boxGeometry args={[.035, .025, .44]} /></mesh>
    </group>
    {services.map(asset => <group key={asset.kind} name={`reference-${asset.kind}`} position={[asset.x, 0, 0]} dispose={null} userData={{ representation: 'generic-service-equipment', nominalDimensions: asset.dims }}>
      {asset.model.parts.map((p, i) => <mesh key={i} name={`${asset.kind}-${p.geometry.userData.component}`} geometry={p.geometry} material={p.material} castShadow receiveShadow />)}
    </group>)}
    {cables.map((geometry, i) => <mesh key={i} geometry={geometry} name={`representative-cable-bundle-${i + 1}`} dispose={null}>
      <meshStandardMaterial color={referenceCableColors[i < 6 ? 'roce' : 'ethernet'].color} roughness={.67} />
    </mesh>)}
    {[-1.2, 1.2].map(x => <group key={x} name="tray-trapeze-support">
      {[-.61, -.07].map(z => <mesh key={z} position={[x, 2.98, z]} material={materials.support} castShadow><cylinderGeometry args={[.005, .005, .55, 12]} /></mesh>)}
      <mesh position={[x, 2.685, -.34]} material={materials.support} castShadow><boxGeometry args={[.035, .025, .6]} /></mesh>
    </group>)}
    <mesh name="epoxy-floor" position={[0, -.045, -.7]} material={materials.floor} receiveShadow><boxGeometry args={[8, .08, 7]} onUpdate={g => metricSurfaceUV(g, .3)} /></mesh>
    {/* Tile joints are geometry so they survive export without a custom floor shader. */}
    {Array.from({ length: 13 }, (_, i) => <mesh key={`x-${i}`} position={[-3.6 + i * .6, -.003, -.7]}><boxGeometry args={[.002, .001, 7]} /><meshStandardMaterial color="#555e67" roughness={.9} /></mesh>)}
    {Array.from({ length: 12 }, (_, i) => <mesh key={`z-${i}`} position={[0, -.003, -4 + i * .6]}><boxGeometry args={[8, .001, .002]} /><meshStandardMaterial color="#555e67" roughness={.9} /></mesh>)}
    <mesh name="rear-wall" position={[0, 1.7, 1.7]} receiveShadow><boxGeometry args={[8, 3.4, .15]} /><meshStandardMaterial color="#b7bec4" roughness={.85} /></mesh>
    {[-1.2, 1.2].map(x => <group key={`fixture-${x}`}>
      <mesh name="luminaire-housing" position={[x, 3.25, -.7]}><boxGeometry args={[.14, .045, 3.1]} /><meshStandardMaterial color="#aeb6be" metalness={.6} roughness={.35} /></mesh>
      <mesh name="luminaire-diffuser" position={[x, 3.22, -.7]}><boxGeometry args={[.09, .008, 3]} /><meshStandardMaterial color="#f6faff" emissive="#e6f1ff" emissiveIntensity={3} /></mesh>
      <rectAreaLight color="#f3f6ff" intensity={30} width={.12} height={3} position={[x, 3.2, -.7]} rotation={[-Math.PI / 2, 0, 0]} />
    </group>)}
  </group>;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function AssetLab() {
  const t = useT();
  const locale = useApp(s => s.uiLocale);
  const [preset, setPreset] = useState<GraphicsPreset>('presentation');
  const [view, setView] = useState<ReviewView>('aisle');
  const [stats, setStats] = useState({ fps: 0, triangles: 0 });
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [comparing, setComparing] = useState(false);
  const [reference, setReference] = useState<ReferenceRequest>({ video: 'TRc0z_qcze0', requestedStartSeconds: 0, notes: '' });
  const [fxLevel, setFxLevel] = useState(0);
  const options = GRAPHICS_PRESETS[preset], maxDpr = graphicsDpr(options, window.devicePixelRatio);
  const [dpr, setDpr] = useState(maxDpr);
  const root = useRef<THREE.Group>(null);
  const pose = useRef<(() => ReviewCamera) | null>(null);
  useEffect(() => { setDpr(maxDpr); setFxLevel(0); }, [maxDpr, preset]);
  const exportAsset = async (bundle = false) => {
    if (!root.current) return;
    setBusy(true); setError('');
    try {
      const canvas = document.querySelector('canvas');
      if (!canvas || !pose.current) throw new Error('Review scene is not ready');
      root.current.userData.aidcReview = reviewRecipe(view, pose.current(), canvas.width, canvas.height, options, dpr);
      // Read camera/PNG before yielding; controls and quality changes are disabled during export.
      const png = bundle ? canvas.toDataURL('image/png') : null;
      const result = await exportSceneGlb(root.current);
      if (bundle) {
        const manifest = await sceneHandoff(new Uint8Array(result as ArrayBuffer), comparing ? reference : null);
        const zip = new JSZip();
        zip.file('scene.glb', result as ArrayBuffer);
        zip.file('browser.png', png!.slice('data:image/png;base64,'.length), { base64: true });
        zip.file('handoff.json', JSON.stringify(manifest, null, 2));
        zip.file('README.txt', 'AIDC scene handoff\n\nscene.glb: exact exported node hierarchy and portable PBR assets in metres, glTF Y-up. Import the full scene; preserve per-node transforms and material slots.\nbrowser.png: current browser render at the camera/output recorded in handoff.json.\nhandoff.json: scene SHA256, actual camera, graphics settings and optional requested reference-video position/notes. The requested position is not verified playback time.\n\nEngine import and reference-video visual equivalence remain pending. This archive does not contain third-party reference media or Unreal/Godot engine binaries.\n');
        download(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), `aidc-scene-handoff-${view}.zip`);
      } else download(new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' }), `aidc-reference-aisle-${preset}.glb`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return <div className="asset-lab" data-asset-lab>
    <aside className="asset-lab-panel">
      <div className="asset-lab-brand">AIDC STUDIO <span>ASSET REVIEW</span></div>
      <h1>{t('assetLab.title')}</h1><p>{t('assetLab.intro')}</p>
      <label>{t('settings.graphics.preset')}<select value={preset} disabled={busy} data-lab-preset onChange={e => setPreset(e.target.value as GraphicsPreset)}>
        {(Object.keys(GRAPHICS_PRESETS) as GraphicsPreset[]).map(key => <option key={key} value={key}>{t(`settings.graphics.${key}`)}</option>)}
      </select></label>
      <div className="asset-lab-views">{(Object.keys(views) as ReviewView[]).map(key => <button key={key} disabled={busy} className={view === key ? 'active' : ''} data-lab-view={key} onClick={() => setView(key)}>{t(`assetLab.${key}`)}</button>)}</div>
      <ReferenceCompareControls enabled={comparing} onEnabled={setComparing} reference={reference} onChange={setReference} disabled={busy} />
      <dl><dt>{t('assetLab.geometry')}</dt><dd>{t('assetLab.geometryDetail')}</dd><dt>{t('assetLab.materials')}</dt><dd>{t('assetLab.materialsDetail')}</dd><dt>{t('assetLab.portability')}</dt><dd>GLB → Blender / Unreal</dd></dl>
      <div className="asset-lab-metrics" data-lab-stats>{stats.fps.toFixed(0)} FPS · {(stats.triangles / 1000).toFixed(0)}k △ · {Math.round(dpr * 100)}%</div>
      <button className="btn" data-lab-export disabled={busy} onClick={() => void exportAsset()}>{t(busy ? 'assetLab.exporting' : 'assetLab.export')}</button>
      <button className="btn" data-lab-handoff disabled={busy} onClick={() => void exportAsset(true)}>{t('assetLab.handoff')}</button>
      <button className="btn ghost" data-lab-png onClick={() => {
        const canvas = document.querySelector('canvas');
        canvas?.toBlob(blob => { if (blob) download(blob, 'aidc-reference-aisle.png'); });
      }}>{t('assetLab.image')}</button>
      {error && <p role="alert">{error}</p>}
      {fxLevel > 0 && <p role="status">{t('assetLab.fallback')}</p>}
      <small>{t('assetLab.disclaimer')}</small>
      {/* i18n-allow-next-line: language endonym */}
      <label className="asset-lab-locale"><select aria-label={t('settings.uiLanguage')} value={locale} onChange={e => useApp.getState().setUiLocale(e.target.value as 'en' | 'ko')}><option value="ko">한국어</option><option value="en">English</option></select></label>
    </aside>
    <main className={`asset-lab-viewport${comparing ? ' comparing' : ''}`}>
      <div className="asset-lab-render">
      <Canvas shadows={{ enabled: !!options.shadows, type: THREE.PCFSoftShadowMap }} dpr={dpr}
        gl={{ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance', alpha: false }}
        camera={{ position: views.aisle.position, fov: 46, near: .02, far: 80 }}>
        <color attach="background" args={['#202831']} />
        <Environment onStats={(fps, triangles) => setStats({ fps, triangles })} />
        {options.adaptive && <PerformanceMonitor onDecline={() => setDpr(d => Math.max(.5, d - .125))} onIncline={() => setDpr(d => Math.min(maxDpr, d + .125))} />}
        <hemisphereLight args={['#dce8f5', '#303335', .65]} />
        <directionalLight position={[-3, 6, -4]} intensity={2} castShadow shadow-mapSize={[options.shadows || 512, options.shadows || 512]} shadow-camera-left={-5} shadow-camera-right={5} shadow-camera-top={5} shadow-camera-bottom={-5} shadow-normalBias={.008} />
        <group ref={root}><AssetRow detailed={options.detailed} /></group>
        <LabCamera view={view} pose={pose} enabled={!busy} />
        {fxLevel < 2 ? <PostFX detailed={options.detailed} ao={options.ao && fxLevel === 0} aoHalfRes={!options.detailed} onBlackFrame={() => setFxLevel(level => Math.min(2, level + 1))} /> : <PlainRender />}
      </Canvas>
      <span className="asset-lab-help">{t('assetLab.controls')}</span>
      </div>
      {comparing && <ReferencePlayer reference={reference} />}
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<AssetLab />);
