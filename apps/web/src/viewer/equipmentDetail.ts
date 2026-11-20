import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, useState } from 'react';
import type { EquipmentModelGroup } from './equipmentModelGroups.ts';
import { loadUsdExterior } from './usdExterior.ts';

const EMPTY: ReadonlySet<string> = new Set();
const WARM_PX = 145;
const ENTER_PX = 230;
const EXIT_PX = 165;

interface Candidate {
  id: string;
  usd?: string;
  bounds: THREE.Sphere;
  height: number;
}

export function selectEquipmentDetail(
  candidates: readonly Candidate[], camera: THREE.Camera, viewportHeight: number, limit: number,
  active: ReadonlySet<string>, scratch: { matrix: THREE.Matrix4; frustum: THREE.Frustum; point: THREE.Vector3 },
) {
  scratch.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  scratch.frustum.setFromProjectionMatrix(scratch.matrix, camera.coordinateSystem);
  const scale = camera.projectionMatrix.elements[5] * viewportHeight / 2;
  const ranked: { id: string; usd?: string; px: number }[] = [];
  for (const candidate of candidates) {
    if (!scratch.frustum.intersectsSphere(candidate.bounds)) continue;
    const depth = -scratch.point.copy(candidate.bounds.center).applyMatrix4(camera.matrixWorldInverse).z;
    if (depth <= 0) continue;
    const px = (candidate.height * scale) / (camera instanceof THREE.PerspectiveCamera ? depth : 1);
    if (px >= WARM_PX) ranked.push({ id: candidate.id, usd: candidate.usd, px });
  }
  ranked.sort((a, b) => b.px - a.px || a.id.localeCompare(b.id));
  return {
    preload: new Set(ranked.slice(0, limit).flatMap(candidate => candidate.usd ? [candidate.usd] : [])),
    near: new Set(ranked
      .filter(rack => rack.px >= (active.has(rack.id) ? EXIT_PX : ENTER_PX))
      .slice(0, limit)
      .map(rack => rack.id)),
  };
}

export function useEquipmentDetail(groups: readonly EquipmentModelGroup[], limit: number) {
  const enabled = limit > 0;
  const candidates = useMemo(() => enabled ? groups.flatMap(group => {
    const usd = group.reference?.nearUsd;
    if (!usd && !group.item.asset?.parametricDetail) return [];
    const height = group.item.dims.h;
    const radius = Math.hypot(group.item.dims.w, group.item.dims.d, height) / 2;
    return group.instances.map(({ id, position, elevation = 0 }) => ({
      id, usd, height,
      bounds: new THREE.Sphere(new THREE.Vector3(position.x, elevation + height / 2, -position.y), radius),
    }));
  }) : [], [groups, enabled]);
  const sampled = useRef(-Infinity);
  const preloaded = useRef<ReadonlySet<string>>(EMPTY);
  const scratch = useMemo(() => ({ matrix: new THREE.Matrix4(), frustum: new THREE.Frustum(), point: new THREE.Vector3() }), []);
  const [selection, setSelection] = useState<{ group: typeof candidates; ids: ReadonlySet<string> }>();
  const previous = selection?.group === candidates ? selection.ids : EMPTY;
  const active = useMemo(() => previous.size > limit ? new Set([...previous].slice(0, limit)) : previous, [previous, limit]);
  useFrame(({ camera, size, clock }) => {
    if (!enabled || !candidates.length) {
      preloaded.current = EMPTY;
      return;
    }
    if (clock.elapsedTime - sampled.current < 0.1) return;
    sampled.current = clock.elapsedTime;
    const { preload, near } = selectEquipmentDetail(candidates, camera, size.height, limit, active, scratch);
    for (const file of preload) {
      if (!preloaded.current.has(file)) void loadUsdExterior(file);
    }
    preloaded.current = preload;
    const previousOrder = [...previous];
    if (near.size !== previous.size || [...near].some((id, index) => id !== previousOrder[index])) {
      setSelection({ group: candidates, ids: near });
    }
  });
  return active;
}
