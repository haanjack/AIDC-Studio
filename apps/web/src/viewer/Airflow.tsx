import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { sampleColormap } from './colormap.ts';
import type { PreparedField } from './field.ts';
import { viewerStatus } from './status.ts';
import { FlowParticles, flowSeeds, TRAIL_SEGMENTS, type FlowClip } from './flowParticles.ts';

/** Massless tracers of the supplied velocity field; no synthetic field or contaminant physics. */
export function Airflow({ field, version = 0, rangeC, count = 10_000, speed = 1, paused = false, clip }: {
  field: PreparedField; version?: number; rangeC: [number, number]; count?: number; speed?: number; paused?: boolean; clip?: FlowClip;
}) {
  const [x0, y0, x1, y1] = clip ?? [-1e6, -1e6, 1e6, 1e6];
  const seeds = useMemo(() => flowSeeds(field, [x0, y0, x1, y1]), [field, version, x0, y0, x1, y1]);
  const hasSeeds = seeds.fluid.length > 0;
  // The grid and GPU buffers persist across solver snapshots; seed pools refresh separately.
  const particles = useMemo(() => new FlowParticles(field, count, seeds, [x0, y0, x1, y1]), [field, count, x0, y0, x1, y1, hasSeeds]);
  useEffect(() => { particles.seeds = seeds; }, [particles, seeds]);
  const buffers = useMemo(() => {
    const lines = new THREE.BufferGeometry(), heads = new THREE.BufferGeometry();
    lines.setAttribute('position', new THREE.BufferAttribute(particles.lines, 3).setUsage(THREE.DynamicDrawUsage));
    lines.setAttribute('color', new THREE.BufferAttribute(new Float32Array(particles.count * TRAIL_SEGMENTS * 8), 4).setUsage(THREE.DynamicDrawUsage));
    heads.setAttribute('position', new THREE.BufferAttribute(particles.heads, 3).setUsage(THREE.DynamicDrawUsage));
    heads.setAttribute('color', new THREE.BufferAttribute(new Float32Array(particles.count * 4), 4).setUsage(THREE.DynamicDrawUsage));
    return { lines, heads };
  }, [particles]);
  const materials = useMemo(() => {
    const line = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const head = new THREE.PointsMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, size: .018, sizeAttenuation: true, toneMapped: false });
    head.onBeforeCompile = shader => { shader.fragmentShader = shader.fragmentShader.replace('#include <map_particle_fragment>', '#include <map_particle_fragment>\n diffuseColor.a *= 1.0 - smoothstep(0.18, 0.5, length(gl_PointCoord - vec2(0.5)));'); };
    head.customProgramCacheKey = () => 'aidc-round-flow-tracer-v1';
    return { line, head };
  }, []);
  const lut = useMemo(() => {
    const colors = new Float32Array(256 * 3), color = new THREE.Color(), value: [number, number, number, number] = [0, 0, 0, 0];
    for (let i = 0; i < 256; i++) { sampleColormap(i / 255, value); color.setRGB(value[0], value[1], value[2], THREE.SRGBColorSpace); colors.set([color.r, color.g, color.b], i * 3); }
    return colors;
  }, []);
  useEffect(() => () => { viewerStatus.flowCount = 0; viewerStatus.flowElapsed = 0; }, [particles]);
  useEffect(() => () => { buffers.lines.dispose(); buffers.heads.dispose(); }, [buffers]);
  useEffect(() => () => { materials.line.dispose(); materials.head.dispose(); }, [materials]);
  const dirtyRef = useRef(true);
  useEffect(() => { dirtyRef.current = true; }, [particles, rangeC, version]);
  useFrame((_, delta) => {
    if (paused && !dirtyRef.current) return;
    if (!paused) particles.step(Math.min(delta, .05) * speed);
    dirtyRef.current = false;
    viewerStatus.flowCount = particles.count;
    viewerStatus.flowElapsed = particles.elapsed;
    const lineColors = buffers.lines.attributes.color.array as Float32Array, headColors = buffers.heads.attributes.color.array as Float32Array;
    const invSpan = 255 / Math.max(.1, rangeC[1] - rangeC[0]);
    const lo = rangeC[0];
    for (let p = 0; p < particles.count; p++) {
      const temperature = field.temp[particles.cells[p]], valid = Number.isFinite(temperature);
      const index = Math.max(0, Math.min(255, Math.round((temperature - lo) * invSpan))) * 3;
      const r = valid ? lut[index] : 0, g = valid ? lut[index + 1] : 0, b = valid ? lut[index + 2] : 0;
      headColors[p * 4] = r; headColors[p * 4 + 1] = g; headColors[p * 4 + 2] = b;
      headColors[p * 4 + 3] = valid ? particles.headAlpha[p] : 0;
      const baseV = p * TRAIL_SEGMENTS * 2;
      for (let v = 0; v < TRAIL_SEGMENTS * 2; v++) {
        const offset = (baseV + v) * 4;
        lineColors[offset] = r; lineColors[offset + 1] = g; lineColors[offset + 2] = b;
        lineColors[offset + 3] = valid ? particles.lineAlpha[baseV + v] : 0;
      }
    }
    if (!paused) {
      buffers.lines.attributes.position.needsUpdate = true;
      buffers.heads.attributes.position.needsUpdate = true;
    }
    buffers.lines.attributes.color.needsUpdate = true;
    buffers.heads.attributes.color.needsUpdate = true;
  });
  return <group renderOrder={20} name="velocity-field-tracers">
    <lineSegments geometry={buffers.lines} material={materials.line} frustumCulled={false} raycast={() => null} />
    <points geometry={buffers.heads} material={materials.head} frustumCulled={false} raycast={() => null} />
  </group>;
}
