import type { WorkloadBlueprint } from '../model/types.ts';
import { findModelPreset, presetModelFields } from './presets.ts';

export const DEFAULT_TRAINING_PRESET = 'glm-5.3';
export const DEFAULT_INFERENCE_PRESET = 'kimi-k3.1-pro';

export function defaultTrainingWorkload(id: string, gpuShare = 1): WorkloadBlueprint {
  const model = findModelPreset(DEFAULT_TRAINING_PRESET)!;
  return {
    id, name: model.name, kind: 'llm-pretrain', gpuShare, presetId: model.id, durationDays: 60,
    model: { ...presetModelFields(model), seqLen: 4096 },
    // Editable planning inputs for a new run.
    training: {
      tokensB: 1000, globalBatchTokensM: 4.194304, precision: 'bf16', tp: 8, pp: 4, ep: 8, cp: 1,
      zeroStage: 3, microBatchSeqs: 1, checkpointEveryMin: 30, checkpointDurationS: 120, mtbfHoursPerGpu: 50000,
    },
  };
}

export function defaultInferenceWorkload(id: string, gpuShare = 1): WorkloadBlueprint {
  const model = findModelPreset(DEFAULT_INFERENCE_PRESET)!;
  return {
    id, name: model.name, kind: 'llm-inference', gpuShare, presetId: model.id, durationDays: 30,
    model: { ...presetModelFields(model), seqLen: 65536 },
    inference: {
      requestsPerSec: 1, inputTokens: 2048, outputTokens: 256, ttftSloMs: 2000, tpotSloMs: 50,
      weightPrecision: 'fp8', kvPrecision: 'fp8', disaggregated: false,
      parallelism: { tp: 16, pp: 1, ep: 16, cp: 1, expertMapping: 'shared' },
    },
  };
}
