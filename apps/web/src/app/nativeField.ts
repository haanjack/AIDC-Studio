import { encodeNativeField, type NativeAnalysisContext, type NativeFieldIdentity } from '@aidc/core';
import { canonicalJSON, experimentDigest, type ExperimentInputs, type ThermalResult } from '@aidc/thermal';

export interface NativeFieldSource {
  inputs: ExperimentInputs;
  result: ThermalResult;
  caseKind: NativeFieldIdentity['caseKind'];
}
/** Keep the exact immutable worker inputs; never reconstruct them from the current project. */
export async function prepareNativeField(source: NativeFieldSource) {
  const { inputs, result, caseKind } = source;
  if (canonicalJSON(result.options) !== canonicalJSON(inputs.options) || !result.blockedFaces) throw new Error('The completed CFD field does not match its captured inputs. Run CFD again.');
  const inputSha256 = await experimentDigest(inputs);
  const context: NativeAnalysisContext = { schema: 'aidc.native-analysis/1', projectId: inputs.project.id, hallId: inputs.options.hallId!, solverVersion: inputs.solverVersion, inputSha256, caseKind, containment: inputs.options.overrides?.containment ?? 'as-designed' };
  return {
    context,
    packet: (sceneSha256: string) => encodeNativeField({ ...result, blockedFaces: result.blockedFaces! }, {
      sceneSha256, projectId: context.projectId, hallId: context.hallId, inputSha256, solverVersion: inputs.solverVersion,
      inputsJSON: canonicalJSON(inputs), caseKind, converged: result.metrics.converged, step: result.metrics.step, residual: result.metrics.residual,
    }),
  };
}
