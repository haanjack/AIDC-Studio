import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { analyzeProject, createGpuExampleProject } from '@aidc/core';
import { selectEquipmentDetail } from '../../web/src/viewer/equipmentDetail.ts';
import { equipmentModelGroups } from '../../web/src/viewer/equipmentModelGroups.ts';
import { setModelIndex } from '../../web/src/viewer/modelIndex.ts';
import { loadUsdExterior } from '../../web/src/viewer/usdExterior.ts';
import { computePlacementTemplate, computePlacementTemplates } from '../../web/src/app/computePlatforms.ts';

const usd = 'rack.usdc.gz';
const z = (n: number) => new THREE.Vector3(0, 0, n);
const candidate = (id: string, center: THREE.Vector3) => ({ id, usd, height: 2.3, bounds: new THREE.Sphere(center, 1.25) });

describe('camera-driven OpenUSD exteriors', () => {
  it('shares an in-flight load, then retries after a temporary worker failure', async () => {
    const file = 'vertiv_xdu2300_near.usdc.gz';
    setModelIndex([file]);
    let attempts = 0;
    let available = false;
    vi.stubGlobal('location', { origin: 'http://localhost' });
    vi.stubGlobal('Worker', class {
      onmessage!: (event: { data: unknown }) => void;
      constructor() { attempts++; }
      terminate() {}
      postMessage() {
        queueMicrotask(() => this.onmessage({ data: available ? [{
          positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          color: [0.5, 0.5, 0.5], metalness: 0, roughness: 0.5, side: THREE.FrontSide,
        }] : null }));
      }
    });
    try {
      const pending = loadUsdExterior(file);
      expect(loadUsdExterior(file)).toBe(pending);
      expect(await pending).toBeNull();
      available = true;
      expect(await loadUsdExterior(file)).toHaveLength(1);
      expect(await loadUsdExterior(file)).toHaveLength(1);
      expect(attempts).toBe(2);
    } finally {
      setModelIndex(null);
      vi.unstubAllGlobals();
    }
  });
  it('shares the near model budget between original geometry and OpenUSD', () => {
    const camera = new THREE.PerspectiveCamera(45,16/9,.1,100);
    camera.updateMatrixWorld();
    const { usd: _, ...helios } = candidate('helios',z(-5));
    const nvidia = candidate('nvidia',z(-6));
    const scratch = { matrix: new THREE.Matrix4(), frustum: new THREE.Frustum(), point: new THREE.Vector3() };
    expect(selectEquipmentDetail([helios,nvidia],camera,900,1,new Set(),scratch))
      .toEqual({near:new Set(['helios']),preload:new Set()});
    expect(selectEquipmentDetail([helios,nvidia],camera,900,2,new Set(),scratch))
      .toEqual({near:new Set(['helios','nvidia']),preload:new Set([usd])});
  });

  it('preloads during approach and uses hysteresis to stop detail from flickering', () => {
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 100);
    const rack = candidate('rack', z(0));
    const scratch = { matrix: new THREE.Matrix4(), frustum: new THREE.Frustum(), point: new THREE.Vector3() };
    const sample = (distance: number, active: string[] = []) => {
      camera.position.copy(z(distance));
      camera.updateMatrixWorld();
      return selectEquipmentDetail([rack], camera, 900, 4, new Set(active), scratch);
    };
    expect(sample(24)).toEqual({ preload: new Set(), near: new Set() });
    expect(sample(14)).toEqual({ preload: new Set([usd]), near: new Set() });
    expect(sample(8).near).toEqual(new Set(['rack']));
    expect(sample(14, ['rack']).near).toEqual(new Set(['rack']));
    expect(sample(19, ['rack']).near).toEqual(new Set());
  });

  it('limits detailed racks and skips equipment behind the camera or outside the view', () => {
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 100);
    camera.updateMatrixWorld();
    const racks = Array.from({ length: 9 }, (_, i) => ({
      ...candidate(String(i), new THREE.Vector3(i / 4, 0, -5 - i / 4)), usd: `rack-${i}.usdc.gz`,
    }));
    racks.push(candidate('behind', z(5)), candidate('offscreen', new THREE.Vector3(12, 0, -2)));
    const scratch = { matrix: new THREE.Matrix4(), frustum: new THREE.Frustum(), point: new THREE.Vector3() };
    for (const limit of [0, 1, 4, 8]) {
      const result = selectEquipmentDetail(racks, camera, 900, limit, new Set(racks.map(rack => rack.id)), scratch);
      expect([...result.near]).toEqual(racks.slice(0, limit).map(rack => rack.id));
      expect([...result.preload]).toEqual(racks.slice(0, limit).map(rack => rack.usd));
    }
  });

  it('selects the GB300 reference geometry for the matching rack and keeps the XDU2300 OpenUSD exterior', () => {
    const project = createGpuExampleProject('gb300-nvl72', 72);
    const rackGroup = () => equipmentModelGroups(project.equipment, analyzeProject(project))
      .find(group => group.item.id === 'nvidia-gb300-nvl72');
    expect(rackGroup()?.reference?.glb).toBe('nvidia_dgx_gb300_simready.glb');
    expect(rackGroup()?.reference?.nearUsd).toBeUndefined();
    expect(rackGroup()?.rackMap?.slots.filter(slot => slot.category === 'switch')).toHaveLength(2);
    project.network.scaleOut.accessPlacement = 'switch-racks';
    expect(rackGroup()?.reference).toBeUndefined();
    expect(rackGroup()?.rackMap?.slots.filter(slot => slot.category === 'switch')).toHaveLength(0);
    const cdu = { ...project.equipment[0], catalogId: 'vertiv-xdu2300' };
    expect(equipmentModelGroups([cdu], null)[0].reference?.nearUsd).toBe('vertiv_xdu2300_near.usdc.gz');
  });
});

it.each(['hgx-b200-dlc-8x', 'hgx-b300-dlc-8x'])('selects a compatible liquid pod for %s', id => {
  const project = createGpuExampleProject('gb300-nvl72', 72);
  expect(computePlacementTemplate(id, 'std-eia-air-du', project)?.id).toBe('std-eia-liquid-uqd-du');
  expect(computePlacementTemplates(id, project).map(template => template.id)).not.toContain('std-eia-air-du');
});
