// The standards profile of a project file. A file written by hand or by another tool can carry anything in `standards` — a
// string, an empty or partial object. The engines read its liquid and rack power unconditionally, so such a file crashed
// every analysis after it was loaded, and the file boundary let it through. The boundary now rejects it by field, and loading
// repairs it: a value that is not a profile is replaced by the one inferred from the racks, as when the field is absent.
import { describe, expect, it } from 'vitest';
import { analyzeProject, createReferenceProject, isStandardsProfile, upgradeProject, validateProjectFile, type Project, type StandardsProfile } from '../src/index.ts';

const base = createReferenceProject({ pods: 1 }).project;
const good = base.standards!;
const withStandards = (standards: unknown) => ({ ...structuredClone(base), standards }) as Project;

describe('standards profile in a project file', () => {
  it('a valid profile is kept as it is', () => {
    const project = withStandards(good);
    expect(isStandardsProfile(project.standards)).toBe(true);
    expect(upgradeProject(project).standards).toEqual(good);
    expect(validateProjectFile(project)).toEqual({ project });
    expect(() => analyzeProject(project)).not.toThrow();
  });

  it('a value that is not a profile is replaced by the inferred one on load, and the project analyses again', () => {
    for (const [name, standards] of Object.entries({ string: 'orv3', 'empty object': {}, 'partial': { rackForm: 'orv3' }, 'liquid missing': { ...good, liquid: undefined }, 'liquid is a string': { ...good, liquid: 'tcs-water' }, 'rack power missing': { rackForm: good.rackForm, liquid: good.liquid }, 'rack power is a number': { ...good, rackPower: 48 }, array: [good] })) {
      const loaded = upgradeProject(withStandards(standards));
      expect(isStandardsProfile(loaded.standards), name).toBe(true);
      expect(loaded.standards!.rackPower, name).toBeTypeOf('string');
      expect(() => analyzeProject(loaded), name).not.toThrow();
    }
    // an absent profile was always inferred; an explicit null is the same case
    expect(isStandardsProfile(upgradeProject(withStandards(null)).standards)).toBe(true);
    expect(isStandardsProfile(upgradeProject({ ...structuredClone(base), standards: undefined }).standards)).toBe(true);
  });

  it('the file boundary rejects a value that is not a profile, and lets a valid one through', () => {
    for (const standards of ['orv3', {}, { rackForm: 'orv3' }, { ...good, liquid: undefined }, { ...good, liquid: 'tcs-water' }, { rackForm: good.rackForm, liquid: good.liquid }, { ...good, rackPower: 48 }, [good]]) {
      expect(validateProjectFile(withStandards(standards)), JSON.stringify(standards)).toEqual({ field: 'standards' });
    }
    // unknown enum values are not a shape problem: the file is taken and the checks say what they make of the values
    expect(validateProjectFile(withStandards({ ...good, rackForm: 'bogus' }))).toHaveProperty('project');
    expect(validateProjectFile(withStandards(null))).toHaveProperty('project');
    expect(validateProjectFile(withStandards(undefined))).toHaveProperty('project');
  });

  it('a hall override that is not an object is dropped on load and rejected at the boundary', () => {
    for (const override of ['orv3', 42, [good]]) {
      const project = structuredClone(base);
      (project.halls[0] as unknown as { standards: unknown }).standards = override;
      expect(validateProjectFile(project)).toEqual({ field: 'halls.standards' });
      const loaded = upgradeProject(project);
      expect(loaded.halls[0].standards, String(override)).toBeUndefined();
      expect(() => analyzeProject(loaded)).not.toThrow();
    }
    // a partial override is what the field is for
    const partial = structuredClone(base);
    partial.halls[0].standards = {};
    expect(validateProjectFile(partial)).toHaveProperty('project');
    expect(upgradeProject(partial).halls[0].standards).toEqual({});
    const typed = structuredClone(base);
    typed.halls[0].standards = { rackForm: 'orv3' } as NonNullable<Project['halls'][number]['standards']>;
    expect(validateProjectFile(typed)).toHaveProperty('project');
  });
});
