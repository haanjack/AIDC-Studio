import type { Hall, Project } from '../model/types.ts';
import type { HallStandardsOverride, StandardsProfile } from './types.ts';

/**
 * Effective standards profile of a hall: the project profile with the hall override applied field by field
 * (`liquid` and `pinned` merge per key). Returns undefined when neither carries a profile (callers treat that as
 * "no standards checks"). Pure; never mutates its inputs.
 *
 * `inferred` is a property of the project's profile as a whole — it has the banner and the Confirm action. The overrides the
 * tools infer (inferHallOverrides) carry the mark too, but it is not applied: a hall must not stay advisory for good because
 * an inferred override was applied while the project was still being inferred (the banner gone, the strictness set to "gate"),
 * and no override confirms a hall of a project that is still inferred.
 */
export function mergeStandardsProfile(base: StandardsProfile, override: HallStandardsOverride | undefined): StandardsProfile {
  if (!override) return base;
  const { liquid, pinned, inferred: _notApplied, ...rest } = override;
  void _notApplied;
  const out: StandardsProfile = { ...base };
  for (const [k, v] of Object.entries(rest)) if (v !== undefined) (out as unknown as Record<string, unknown>)[k] = v;
  out.liquid = { ...base.liquid, ...stripUndefined(liquid ?? {}) };
  out.pinned = { ...base.pinned, ...stripUndefined(pinned ?? {}) };
  return out;
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export function effectiveStandardsProfile(project: Pick<Project, 'standards' | 'halls'>, hallOrId?: Hall | string): StandardsProfile | undefined {
  const hall = typeof hallOrId === 'string' ? project.halls.find((h) => h.id === hallOrId) : hallOrId;
  const base = project.standards;
  if (!base) return undefined;
  return mergeStandardsProfile(base, hall?.standards);
}

/** New standards checks are advisory (`info`) while the profile is inferred and not yet confirmed (proposal §2.5). */
export function standardsChecksAdvisoryOnly(profile: StandardsProfile | undefined): boolean {
  return !profile || profile.inferred === true || profile.strictness === 'advisory';
}
