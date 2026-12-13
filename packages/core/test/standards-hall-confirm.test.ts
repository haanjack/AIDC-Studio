// `inferred` marks a standards profile the tools inferred for a legacy project: its checks stay `info` until the user
// confirms the profile. The per-hall overrides the tools infer (inferHallOverrides) carry the same mark. A hall's effective
// profile is the project profile with its override applied — and the override's mark used to come along, so a hall with an
// applied override stayed advisory for good: the banner was gone, the strictness said "gate", and the checks never left `info`.
// The mark belongs to the project profile as a whole; an override cannot confirm a hall either.
import { describe, expect, it } from 'vitest';
import { createReferenceProject, effectiveStandardsProfile, standardsChecksAdvisoryOnly, standardsCheckReport, type HallStandardsOverride, type Project, type StandardsProfile, type StandardsCheckResult } from '../src/index.ts';

const base = createReferenceProject({ pods: 1 }).project;
const { inferred: _legacy, ...confirmedProfile } = base.standards!;
void _legacy;
const profile: StandardsProfile = { ...confirmedProfile, strictness: 'gate' };
const inferredProfile: StandardsProfile = { ...confirmedProfile, strictness: 'advisory', inferred: true };
const hall = base.halls[0];
/** what inferHallOverrides hands back for a hall whose racks imply another frame and power interface */
const inferredOverride: HallStandardsOverride = { rackForm: 'orv3-mgx', rackPower: 'vendor-busbar', liquid: { ...profile.liquid }, pinned: { ...profile.pinned }, inferred: true };
const { inferred: _mark, ...chosenOverride } = inferredOverride;
void _mark;
/** an override that claims the opposite changes nothing either */
const denyOverride: HallStandardsOverride = { ...chosenOverride, inferred: false };
const overrides: HallStandardsOverride[] = [inferredOverride, chosenOverride, denyOverride];
const project = (p: StandardsProfile, override: HallStandardsOverride | undefined): Project => ({ ...base, standards: p, halls: base.halls.map((h, i) => (i === 0 ? { ...h, standards: structuredClone(override) } : h)) });
const rows = (results: StandardsCheckResult[], hallId: string) => results.filter((r) => r.hallId === hallId).map((r) => [r.id, r.status, r.severity, r.naturalSeverity]);

describe('the inferred mark of a hall override', () => {
  it('applies the override\'s values, but leaves the project\'s confirmation in charge', () => {
    const effective = effectiveStandardsProfile(project(profile, inferredOverride), hall.id)!;
    expect(effective.rackForm).toBe(inferredOverride.rackForm);
    expect(effective.rackPower).toBe(inferredOverride.rackPower);
    expect(effective.inferred).toBeUndefined();
    expect(standardsChecksAdvisoryOnly(effective)).toBe(false);
    // a project that is still inferred is advisory in every hall, whatever its override says
    for (const override of overrides) {
      const e = effectiveStandardsProfile(project(inferredProfile, override), hall.id)!;
      expect(e.inferred).toBe(true);
      expect(standardsChecksAdvisoryOnly(e)).toBe(true);
    }
    // without an override the project profile applies as it is
    expect(effectiveStandardsProfile(project(profile, undefined), hall.id)).toEqual(profile);
    expect(effectiveStandardsProfile(project(inferredProfile, undefined), hall.id)).toEqual(inferredProfile);
  });

  it('makes no difference to the checks of a confirmed project', () => {
    const marked = rows(standardsCheckReport(project(profile, inferredOverride)).results, hall.id);
    const chosen = rows(standardsCheckReport(project(profile, chosenOverride)).results, hall.id);
    expect(marked.length).toBeGreaterThan(5);
    expect(marked).toEqual(chosen);
  });

  it('leaves an inferred project\'s checks at info in that hall too', () => {
    for (const override of overrides) {
      const marked = rows(standardsCheckReport(project(inferredProfile, override)).results, hall.id);
      expect(marked.length).toBeGreaterThan(5);
      expect(marked.every(([, , severity]) => severity === 'info')).toBe(true);
    }
  });
});
