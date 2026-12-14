import type { Project } from '@aidc/core';
import { isDesignOf } from '../store/appStore.ts';
import type { ThermalOptions } from '@aidc/thermal';

/** What a CFD topology comparison is made for: the design, the catalog, and the options the cooling page shows. */
export interface ComparisonInputs {
  project: Project;
  libraryVersion: number;
  thermal: { options: ThermalOptions };
}

/**
 * Whether a topology comparison made for `prev` is no longer about what is shown. It runs the design as it is with the
 * cooling options as they are, against an alternative; measured before this was seen to, the comparison and its table
 * stayed after the load factor, the supply temperature, the containment or the blanking was changed on the page — read as
 * the current option's result for options it was not run with. A record the app stores back into the project (a CFD
 * snapshot, the document language) is not a change of the design, and does not cancel a running comparison.
 */
export function comparisonOutlived(state: ComparisonInputs, prev: ComparisonInputs): boolean {
  return !isDesignOf(state.project, prev.project) || state.libraryVersion !== prev.libraryVersion || state.thermal.options !== prev.thermal.options;
}
