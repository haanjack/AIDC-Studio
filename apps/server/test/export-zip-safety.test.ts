import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { createNvidiaReferenceProject } from '../../../packages/core/src/index.ts';
import { assertSafeZipPath, buildExportZip } from '../src/export-zip.ts';
import { DEFAULTS } from '../src/paths.ts';

describe('export ZIP path safety (Zip-Slip guard)', () => {
  it('rejects traversal, absolute, backslash, drive-letter and NUL archive paths', () => {
    for (const bad of ['aidc-drawings/../escape.svg', '/abs/path.svg', 'a\\b.svg', 'C:/evil.svg', 'a/\0b.svg', 'a//b.svg', 'a/./b.svg']) {
      expect(() => assertSafeZipPath(bad)).toThrow(/Unsafe export archive entry path/);
    }
    expect(assertSafeZipPath('aidc-drawings/101-hall-plan.svg')).toBe('aidc-drawings/101-hall-plan.svg');
  });

  it('sanitizes crafted podId values so drawings ZIP exports contain no traversal segments', async () => {
    const project = structuredClone(createNvidiaReferenceProject({ pods: 1 }).project);
    for (const eq of project.equipment) {
      if (eq.podId === 'pod-01') eq.podId = '/../evil';
    }
    const { buffer } = await buildExportZip(project, null, 'drawings', {
      templatesRoot: DEFAULTS.templatesRoot,
      modelsDir: DEFAULTS.publicAssets,
    });
    const zip = await JSZip.loadAsync(buffer);
    const names = Object.keys(zip.files);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(name.includes('..')).toBe(false);
      expect(name.startsWith('aidc-drawings/')).toBe(true);
    }
  });
});
