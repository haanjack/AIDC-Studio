// The Llama inference workload the GPU examples carried until they moved to the Kimi K3.1 Pro default (workload/defaults.ts).
// Sizing cases were written against it, so they pin it instead of following whichever model an example defaults to.
import { applyModelPreset, findModelPreset, type Project, type WorkloadBlueprint } from '../src/index.ts';

/** Replaces the example's inference workload with the Llama 3.1 one it used to carry (8B on accelerator cards, else 70B). */
export function llamaInferenceWorkload(project: Project, accelerator = false): WorkloadBlueprint {
  const workload = project.workloads[0], preset = findModelPreset(accelerator ? 'llama3.1-8b' : 'llama3.1-70b')!;
  workload.presetId = preset.id;
  workload.model = { ...applyModelPreset(workload.model, preset), seqLen: 4096 };
  Object.assign(workload.inference!, {
    weightPrecision: 'bf16', kvPrecision: 'fp16', parallelism: { tp: accelerator ? 1 : 8, pp: 1, ep: 1, cp: 1, expertMapping: 'shared' },
  });
  return workload;
}
