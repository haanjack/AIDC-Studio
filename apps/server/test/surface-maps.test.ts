import {describe, expect, it} from 'vitest';
import * as THREE from 'three';
import {industrialMaterial, surfaceMaps} from '../../web/src/viewer/assets/surfaceMaps.ts';

function finishMetrics(size: 512 | 1024) {
  const maps = surfaceMaps('brushed', size);
  const normal = (maps.normal.image as {data: Uint8Array}).data;
  const roughness = (maps.roughness.image as {data: Uint8Array}).data;
  let normalEnergy = 0, rowEnergy = 0, slopeEnergy = 0, roughX = 0, roughY = 0, seamX = 0, seamY = 0;
  for (let y = 0; y < size; y++) {
    let row = 0;
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4, nx = normal[i] - 127.5, ny = normal[i + 1] - 127.5;
      row += ny; normalEnergy += ny * ny; slopeEnergy += nx * nx + ny * ny;
      roughX += (roughness[i + 1] - roughness[(y * size + (x + 1) % size) * 4 + 1]) ** 2;
      roughY += (roughness[i + 1] - roughness[(((y + 1) % size) * size + x) * 4 + 1]) ** 2;
    }
    rowEnergy += (row / size) ** 2;
    seamX += (roughness[y * size * 4 + 1] - roughness[(y * size + size - 1) * 4 + 1]) ** 2;
    seamY += (roughness[y * 4 + 1] - roughness[((size - 1) * size + y) * 4 + 1]) ** 2;
  }
  return {maps, normal, roughness, coherentRows: rowEnergy * size / normalEnergy,
    slopeRms: Math.sqrt(slopeEnergy / (size * size)) / 127.5,
    directionality: roughY / roughX, seamX: seamX * size / roughX, seamY: seamY * size / roughY};
}

describe('portable brushed-metal finish', () => {
  it.each([512, 1024] as const)('avoids full-width scanlines and a hard repeat seam at %i pixels', size => {
    const metrics = finishMetrics(size);
    // A coherent sine stripe has almost all its energy in row means. Realistic
    // irregular marks vary along the row while retaining a preferred direction.
    expect(metrics.coherentRows).toBeLessThan(.15);
    expect(metrics.directionality).toBeGreaterThan(4);
    expect(metrics.seamX).toBeLessThan(2.5); expect(metrics.seamY).toBeLessThan(2.5);
    for (let i = 0; i < metrics.roughness.length; i += 4) {
      if (metrics.roughness[i] !== 255 || metrics.roughness[i + 2] !== 255 || metrics.roughness[i + 3] !== 255) throw new Error('Non-portable ORM channels');
      if (metrics.normal[i + 2] < 250 || metrics.normal[i + 3] !== 255) throw new Error('Invalid shallow tangent normal');
    }
    expect(metrics.maps.normal.colorSpace).toBe(THREE.NoColorSpace);
    expect(metrics.maps.roughness.colorSpace).toBe(THREE.NoColorSpace);
  });

  it('retains physical normal strength when changing texture resolution', () => {
    const low = finishMetrics(512), high = finishMetrics(1024);
    expect(low.slopeRms / high.slopeRms).toBeGreaterThan(.85);
    expect(low.slopeRms / high.slopeRms).toBeLessThan(1.15);
    const material = industrialMaterial('brushed', '#9da8b0', .65);
    expect(material.normalScale.toArray()).toEqual([1, 1]);
    expect(material.roughnessMap).toBe(material.metalnessMap);
    material.dispose();
  });
});
