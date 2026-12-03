import { describe, expect, it } from 'vitest';
import { analyzeProject, cableViewRows, createGpuExampleProject, scalableUnitTag, upgradeProject } from '../../../packages/core/src/index.ts';
import { connectedRackCable } from '../../web/src/viewer/connectedRackCable.ts';

describe('rack-to-rack connection preview', () => {
  const project = createGpuExampleProject('mi355x', 128);
  const analysis = analyzeProject(project);
  const rows = cableViewRows(project, analysis);

  it('joins the selected OOB cable in one continuous mesh path', () => {
    const row = rows.find(row => row.cableId === 'OOB-H1-000003')!;
    const route = connectedRackCable(project, analysis, project.halls[0], row)!;
    expect(route.trayIds).toEqual(['tray-pod-01-a']);
    expect(route.jacketKeys.size).toBe(2);
    expect(route.lengthM).toBeLessThanOrEqual(row.lengthM);
    route.path.curves.slice(1).forEach((segment, index) => {
      expect(segment.getPoint(0).distanceTo(route.path.curves[index].getPoint(1))).toBeLessThan(1e-6);
    });
  });

  it('leaves an unresolved breakout and a missing tray unjoined', () => {
    const row = rows.find(row => row.cableId === 'OOB-H1-000003')!;
    const breakout = { ...row, fromEndpoint: { ...row.fromEndpoint, port: row.fromEndpoint.port + '/1' } };
    expect(connectedRackCable(project, analysis, project.halls[0], breakout)).toBeUndefined();
    expect(connectedRackCable({ ...project, trays: [] }, analysis, project.halls[0], row)).toBeUndefined();
  });

  it('upgrades legacy tags without changing connection keys', () => {
    const legacy = {
      ...project,
      equipment: project.equipment.map(e => ({ ...e, tag: e.tag.replace(/^SU(?=\d+-)/, 'DU') })),
    };
    expect(legacy.equipment.some(e => /^DU\d+-/.test(e.tag))).toBe(true);
    const updated = upgradeProject(legacy);
    expect(updated.equipment.map(e => e.tag)).toEqual(project.equipment.map(e => e.tag));
    expect(updated.equipment.map(e => e.id)).toEqual(legacy.equipment.map(e => e.id));
    expect(cableViewRows(updated, analyzeProject(updated)).map(row => row.connectionKey))
      .toEqual(rows.map(row => row.connectionKey));
  });

  it('updates tags within a namespaced sample without renaming device roles', () => {
    expect(scalableUnitTag('DECODE-DU01-A-CDU1')).toBe('DECODE-SU01-A-CDU1');
    expect(scalableUnitTag('RDU02')).toBe('RDU02');
  });
});
