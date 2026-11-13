import { expect, it } from 'vitest';
import { analyzeProject, createReferenceProject, duplicateHall, exportLayoutJson, normalizeCableColorCodes, resolveCableColorCodes, setCableColorCode, upgradeProject } from '../../../packages/core/src/index.ts';
import { cableAppearance } from '../../web/src/viewer/cableAppearance.ts';

function fixture() { return createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false }).project; }

it('inherits project conventions by field while keeping hall overrides independent', () => {
  const p = fixture(), hallId = p.halls[0].id;
  p.halls.push({ ...structuredClone(p.halls[0]), id: 'second', name: 'Second' });
  setCableColorCode(p, null, 'oob', { color: '#aabbcc', meaning: 'Management' });
  setCableColorCode(p, hallId, 'oob', { color: '#123456' });
  expect(resolveCableColorCodes(p, hallId).oob).toEqual({ color: '#123456', meaning: 'Management' });
  expect(resolveCableColorCodes(p, 'second').oob).toEqual({ color: '#aabbcc', meaning: 'Management' });
  setCableColorCode(p, null, 'oob', { color: '#ff0000', meaning: 'Control' });
  expect(resolveCableColorCodes(p, hallId).oob).toEqual({ color: '#123456', meaning: 'Control' });
  setCableColorCode(p, hallId, 'oob', { meaning: '' });
  expect(resolveCableColorCodes(p, hallId).oob).toEqual({ color: '#ff0000', meaning: '' });
  setCableColorCode(p, hallId, 'oob', undefined);
  expect(p.halls[0].cableColorCodes).toBeUndefined();
  expect(resolveCableColorCodes(p, hallId).oob).toEqual(resolveCableColorCodes(p, 'second').oob);
  expect(() => setCableColorCode(p, 'missing', 'oob', { color: '#ffffff' })).toThrow('Unknown data hall');
});

it('normalizes invalid imported display data without changing physical semantics', () => {
  expect(normalizeCableColorCodes({ oob: { color: 'url(evil)', meaning: '  a\n b  ' }, roce: { color: '#ABCDEF' }, ethernet: { color: '#123' }, storage: null, unknown: { color: '#ffffff' } })).toEqual({ oob: { meaning: 'a  b' }, roce: { color: '#abcdef' } });
  expect(normalizeCableColorCodes([])).toEqual({});
  expect(normalizeCableColorCodes({ ib: { meaning: 'x'.repeat(100) } }).ib?.meaning).toHaveLength(80);
  const p = fixture(), before = analyzeProject(p);
  setCableColorCode(p, null, 'roce', { color: '#e63946', meaning: 'Customer compute' });
  setCableColorCode(p, p.halls[0].id, 'ethernet', { color: '#ffe100', meaning: 'Front-end' });
  expect({ ...analyzeProject(p), generatedAt: '' }).toEqual({ ...before, generatedAt: '' });
});

it('preserves conventions through JSON/upgrade, hall duplication and renderer-neutral export', () => {
  const p = fixture(), hallId = p.halls[0].id;
  setCableColorCode(p, null, 'storage', { color: '#00ffcc', meaning: 'Storage fabric' });
  setCableColorCode(p, hallId, 'storage', { color: '#a020f0', meaning: 'Hall A storage' });
  const restored = upgradeProject(JSON.parse(JSON.stringify(p)));
  expect(restored.cableColorCodes).toEqual(p.cableColorCodes);
  expect(restored.halls[0].cableColorCodes).toEqual(p.halls[0].cableColorCodes);
  const duplicate = duplicateHall(restored, hallId, { withLayout: false });
  expect(resolveCableColorCodes(duplicate.project, duplicate.hallId).storage).toEqual(resolveCableColorCodes(p, hallId).storage);
  const layout = JSON.parse(exportLayoutJson(restored));
  expect(layout.halls[0].cableColorCodes).toEqual(resolveCableColorCodes(p, hallId));
  expect(cableAppearance(p, hallId).storage).toMatchObject(layout.halls[0].cableColorCodes.storage);
});
