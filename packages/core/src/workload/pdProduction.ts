export interface PdProductionModel {
  offeredRequestsPerSec: number;
  uncachedInputTokens: number;
  outputTokens: number;
  /** Undefined when a fully cached prompt needs no prefill work. */
  prefillRequestsPerSec?: number;
  /** Linearized fabric bound, applied at the handoff. Undefined without a fabric estimate. */
  networkRequestsPerSec?: number;
  decodeRequestsPerSec: number;
  prefillSeconds: number;
  transferSeconds: number;
  decodeTokenSeconds: number;
}

export interface PdProductionSample {
  t: number;
  prefillTokensPerSec: number;
  outputTokensPerSec: number;
  cumulativeOutputTokens: number;
  waitingPrefill: number;
  waitingTransfer: number;
  waitingDecode: number;
}

/** The smallest of the offered rate and the three stage capacities. */
export function pdProductionLimit(model: PdProductionModel) {
  const limits = [
    ['demand', model.offeredRequestsPerSec],
    ['prefill', model.prefillRequestsPerSec ?? Infinity],
    ['network', model.networkRequestsPerSec ?? Infinity],
    ['decode', model.decodeRequestsPerSec],
  ] as const;
  return limits.reduce((limit, stage) => stage[1] < limit[1] ? stage : limit)[0];
}

const STEPS_PER_SECOND = 20;

/**
 * Open-loop fluid estimate. The three queues carry fractional requests. Prefill
 * and transfer incur their modeled service times. Each request admitted to
 * Decode contributes output over its generation time at the modeled TPOT.
 * Rates are trailing one-second averages. The sample at t=0 starts an empty run.
 */
export function simulatePdProduction(model: PdProductionModel, sampleCount: number): PdProductionSample[] {
  if (sampleCount < 1) return [];
  const steps = (sampleCount - 1) * STEPS_PER_SECOND;
  const prefillCompletions = new Float64Array(steps);
  const transfers = new Float64Array(steps);
  const decodeDepartures = new Float64Array(steps);
  const ticks = (seconds: number) => Math.ceil(seconds * STEPS_PER_SECOND);
  const prefillDelay = ticks(model.prefillSeconds);
  const transferDelay = ticks(model.transferSeconds);
  const decodeDuration = Math.max(1, ticks(model.decodeTokenSeconds * model.outputTokens));
  const arrivals = model.offeredRequestsPerSec / STEPS_PER_SECOND;
  const prefillCapacity = (model.prefillRequestsPerSec ?? Infinity) / STEPS_PER_SECOND;
  const networkCapacity = (model.networkRequestsPerSec ?? Infinity) / STEPS_PER_SECOND;
  const decodeCapacity = model.decodeRequestsPerSec / STEPS_PER_SECOND;
  let waitingPrefill = 0, waitingTransfer = 0, waitingDecode = 0;
  let decoding = 0, prefillTokens = 0, outputTokens = 0, cumulativeOutputTokens = 0;
  const samples: PdProductionSample[] = [{
    t: 0, prefillTokensPerSec: 0, outputTokensPerSec: 0, cumulativeOutputTokens: 0,
    waitingPrefill, waitingTransfer, waitingDecode,
  }];

  for (let step = 0; step < steps; step++) {
    waitingPrefill += arrivals;
    const admitted = Math.min(waitingPrefill, prefillCapacity);
    waitingPrefill -= admitted;
    if (step + prefillDelay < steps) prefillCompletions[step + prefillDelay] += admitted;

    const completed = prefillCompletions[step];
    prefillTokens += completed * model.uncachedInputTokens;
    waitingTransfer += completed;
    const sent = Math.min(waitingTransfer, networkCapacity);
    waitingTransfer -= sent;
    if (step + transferDelay < steps) transfers[step + transferDelay] += sent;

    waitingDecode += transfers[step];
    const started = Math.min(waitingDecode, decodeCapacity);
    waitingDecode -= started;
    if (step + decodeDuration < steps) decodeDepartures[step + decodeDuration] += started;
    decoding = Math.max(0, decoding + started - decodeDepartures[step]);
    outputTokens += decoding * model.outputTokens / decodeDuration;

    if ((step + 1) % STEPS_PER_SECOND === 0) {
      cumulativeOutputTokens += outputTokens;
      samples.push({
        t: (step + 1) / STEPS_PER_SECOND, prefillTokensPerSec: prefillTokens, outputTokensPerSec: outputTokens,
        cumulativeOutputTokens, waitingPrefill, waitingTransfer, waitingDecode,
      });
      prefillTokens = 0;
      outputTokens = 0;
    }
  }
  return samples;
}
