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
import { ReferenceAisle } from './assets/ReferenceAisle.tsx';
import {referenceServerSpec,referenceViewpoints,type RackCoolingReference} from './assets/referenceServers.ts';
import { REVIEW_VIEWS as views, reviewRecipe, type ReviewView, type ReviewCamera } from './assets/reviewRecipe.ts';
import { sceneHandoff, type ReferenceRequest } from './assets/sceneHandoff.ts';
import { ReferenceCompareControls, ReferencePlayer } from './ReferenceCompare.tsx';
import { PostFX, PlainRender } from './PostFX.tsx';
import { GRAPHICS_PRESETS, graphicsDpr, type GraphicsPreset } from '../app/graphics.ts';
import { useT } from '../i18n/index.ts';
import { useApp } from '../store/appStore.ts';
import '../styles/theme.css';
import './assetLab.css';

function LabCamera({ view, viewpoints,pose, enabled = true }: { view: ReviewView;viewpoints:typeof views; pose: React.RefObject<(() => ReviewCamera) | null>; enabled?: boolean }) {
  const camera = useThree(s => s.camera);
  const controls = useRef<OrbitControlsImpl>(null);
  useEffect(() => {
    camera.position.set(...viewpoints[view].position);
    controls.current?.target.set(...viewpoints[view].target);
    controls.current?.update();
    const read = () => ({ position: camera.position.toArray(), target: controls.current?.target.toArray() ?? [...viewpoints[view].target],up:camera.up.toArray(), verticalFovDeg: (camera as THREE.PerspectiveCamera).fov,nearM:(camera as THREE.PerspectiveCamera).near,farM:(camera as THREE.PerspectiveCamera).far });
    pose.current = read;
    return () => { if (pose.current === read) pose.current = null; };
  }, [camera, view,viewpoints, pose]);
  // Close enough to read the rack captions (plates 3–18 mm tall, drawn as geometry so they stay sharp); the main viewer's
  // own rig lets the camera closer still.
  return <OrbitControls ref={controls} makeDefault enabled={enabled} minDistance={.05} maxDistance={15} maxPolarAngle={Math.PI * .49} />;
}

function Environment({ onStats, shadows }: { onStats: (fps: number, triangles: number) => void; shadows: number }) {
  const { gl, scene } = useThree();
  const elapsed = useRef(0), frames = useRef(0);
  const lightRef = useRef<THREE.DirectionalLight>(null);
  const [contextEpoch, setContextEpoch] = useState(0);
  useEffect(() => {
    const canvas = gl.domElement;
    const onLost = (e: Event) => { e.preventDefault(); };
    const onRestored = () => setContextEpoch((n) => n + 1);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    return () => {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    };
  }, [gl]);
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl), room = new RoomEnvironment();
    const target = pmrem.fromScene(room, .04);
    scene.environment = target.texture; scene.environmentIntensity = .65;
    gl.toneMapping = THREE.NoToneMapping;
    gl.info.autoReset = false;
    RectAreaLightUniformsLib.init();
    return () => { scene.environment = null; target.dispose(); room.dispose(); pmrem.dispose(); };
  }, [gl, scene, contextEpoch]);
  useEffect(() => {
    const l = lightRef.current;
    if (!l) return;
    if (l.shadow.map) { l.shadow.map.dispose(); l.shadow.map = null; }
    l.shadow.mapSize.set(shadows || 512, shadows || 512);
    l.shadow.needsUpdate = true;
  }, [shadows, contextEpoch]);
  useFrame(() => gl.info.reset(), -1);
  useFrame((_, delta) => { elapsed.current += delta; frames.current++; if (elapsed.current >= 1) { onStats(frames.current / elapsed.current, gl.info.render.triangles); elapsed.current = 0; frames.current = 0; } }, 2);
  return <directionalLight ref={lightRef} position={[-3, 6, -4]} intensity={2} castShadow shadow-mapSize={[shadows || 512, shadows || 512]} shadow-camera-left={-5} shadow-camera-right={5} shadow-camera-top={5} shadow-camera-bottom={-5} shadow-normalBias={.008} />;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function AssetLab() {
  const t = useT();
  const locale = useApp(s => s.uiLocale);
  const [preset, setPreset] = useState<GraphicsPreset>('presentation');
  const [view, setView] = useState<ReviewView>(()=>{const requested=new URLSearchParams(window.location.search).get('view');return requested&&Object.hasOwn(views,requested)?requested as ReviewView:'aisle';});
  const [referenceCooling,setReferenceCooling]=useState<RackCoolingReference>(() => {
    const cooling = new URLSearchParams(window.location.search).get('cooling');
    return cooling === 'air' || cooling === 'liquid-in-rack' ? cooling : 'liquid';
  });
  const serverReference=useMemo(()=>referenceServerSpec(referenceCooling),[referenceCooling]),viewpoints=useMemo(()=>referenceViewpoints(referenceCooling),[referenceCooling]);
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
      const recipe=reviewRecipe(view, pose.current(), canvas.width, canvas.height, options, dpr);
      recipe.views=structuredClone(viewpoints);recipe.referenceServer=structuredClone(serverReference.summary);
      root.current.userData.aidcReview=recipe;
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
      <label>{t('assetLab.referenceServer')}<select data-lab-cooling value={referenceCooling} disabled={busy} onChange={e=>setReferenceCooling(e.target.value as RackCoolingReference)}>
        <option value="liquid">{t('assetLab.liquid')}</option><option value="liquid-in-rack">{t('assetLab.inRackCdu')}</option><option value="air">{t('assetLab.air')}</option>
      </select></label>
      <small data-lab-reference-size>{t('assetLab.nodeHeight')}: {serverReference.summary.units}{serverReference.summary.unit} · {(serverReference.summary.nodeHeightM*1000).toFixed(1)} mm · {t('assetLab.nodesPerRack')}: {serverReference.summary.nodesPerRack}</small>
      <small>{t('assetLab.planningPreset')}</small>
      <div className="asset-lab-views">{(Object.keys(views) as ReviewView[]).map(key => <button key={key} disabled={busy} className="btn sm" aria-pressed={view === key} data-lab-view={key} onClick={() => setView(key)}>{t(key === 'serverRear' && referenceCooling === 'liquid-in-rack' ? 'assetLab.rackRear' : `assetLab.${key}`)}</button>)}</div>
      {view==='gpu'&&<p role="status" data-lab-gpu-hint>{t('assetLab.gpuHint')}</p>}
      <ReferenceCompareControls enabled={comparing} onEnabled={setComparing} reference={reference} onChange={setReference} disabled={busy} />
      <dl><dt>{t('assetLab.geometry')}</dt><dd>{t('assetLab.geometryDetail')}</dd><dt>{t('assetLab.materials')}</dt><dd>{t('assetLab.materialsDetail')}</dd><dt>{t('assetLab.portability')}</dt><dd>GLB → Godot / Blender</dd></dl>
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
      <Canvas shadows={{ enabled: !!options.shadows, type: THREE.PCFShadowMap }} dpr={dpr}
        gl={{ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance', alpha: false }}
        camera={{ position: views.aisle.position, fov: 46, near: .02, far: 80 }}>
        <color attach="background" args={['#202831']} />
        <Environment onStats={(fps, triangles) => setStats({ fps, triangles })} shadows={options.shadows} />
        {options.adaptive && <PerformanceMonitor onDecline={() => setDpr(d => Math.max(.5, d - .125))} onIncline={() => setDpr(d => Math.min(maxDpr, d + .125))} />}
        <hemisphereLight args={['#dce8f5', '#303335', .65]} />
        <group ref={root}><ReferenceAisle detailed={options.detailed} cooling={referenceCooling}/></group>
        <LabCamera view={view} viewpoints={viewpoints} pose={pose} enabled={!busy} />
        {fxLevel < 2 ? <PostFX detailed={options.detailed} ao={options.ao && fxLevel === 0} aoHalfRes={!options.detailed} onBlackFrame={() => setFxLevel(level => Math.min(2, level + 1))} /> : <PlainRender />}
      </Canvas>
      <span className="asset-lab-help">{t('assetLab.controls')}</span>
      </div>
      {comparing && <ReferencePlayer reference={reference} />}
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<AssetLab />);
