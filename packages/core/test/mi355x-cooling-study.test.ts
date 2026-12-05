import { describe, expect, it } from 'vitest';
import { gallerySpanDistance } from '../src/layout/galleryElevation.ts';
import { mi355xCoolingStudy } from '../src/planning/mi355xCoolingStudy.ts';

describe('6,912 GPU MI355X cooling study', () => {
  const {row,rack,envelope} = mi355xCoolingStudy();

  it('holds compute count, facility load and service access constant', () => {
    expect([row.cduCount,rack.cduCount]).toEqual([18,108]);
    for (const study of [row,rack]) {
      expect(study.equipment.filter(unit=>unit.category==='gpu-rack')).toHaveLength(108);
      expect(study.clearances.front).toBeCloseTo(1.50);
      expect(study.clearances.rear).toBeCloseTo(1.20);
    }
    expect(rack.areaM2).toBeCloseTo(row.areaM2);
    expect(rack.facilityFlowLpm).toBeCloseTo(row.facilityFlowLpm);
    expect(rack.rack).toMatchObject({w:envelope.width,d:envelope.depth});
    expect(rack.fwsM).toBeGreaterThan(row.fwsM);
    expect(rack.tcsM).toBeLessThan(row.tcsM);
  });

  it('preserves the normal flow target and distinguishes the loss of a shared CDU from a local one', () => {
    expect(row.normalLpm).toBeGreaterThanOrEqual(row.requiredLpm);
    expect(rack.normalLpm).toBe(rack.requiredLpm);
    expect(row.outageRackIds).toHaveLength(12);
    expect(row.outageLpm).toBeGreaterThan(0);
    expect(row.outageLpm).toBeLessThan(row.requiredLpm);
    expect(rack.outageRackIds).toHaveLength(1);
    expect(rack.outageLpm).toBe(0);
    expect(rack.pumpHeadKPa).toBeGreaterThan(rack.rackDpKPa);
  });

  it('keeps study facility and server pipes clear of the opposite circuit and supply/return lines', () => {
    for (const study of [row,rack]) {
      let smallestGap = Infinity;
      for (let i=0; i<study.pipes.length; i++) {
        const a=study.pipes[i];
        for (let j=i+1; j<study.pipes.length; j++) {
          const b=study.pipes[j];
          if (a.circuit===b.circuit && (a.return===b.return || (study.mode==='row' && a.circuit==='TCS'))) continue;
          const radius = (a.dnMM + b.dnMM) / 2000 + .01;
          if ((['x','y','z'] as const).some(axis=>
            Math.max(a.a[axis],a.b[axis])+radius < Math.min(b.a[axis],b.b[axis]) ||
            Math.max(b.a[axis],b.b[axis])+radius < Math.min(a.a[axis],a.b[axis]))) continue;
          smallestGap = Math.min(smallestGap, gallerySpanDistance(a.a,a.b,b.a,b.b)-radius);
        }
      }
      expect(smallestGap).toBeGreaterThanOrEqual(-1e-8);
    }
  });
});
