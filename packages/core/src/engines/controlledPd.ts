export interface ControlledPdPoint {
  prefillReplicas: number;
  decodeReplicas: number;
  requestsPerSec: number;
  outputTokensPerSec: number;
  averageItPowerKW: number;
  kWhPerMillionOutputTokens: number;
  cycleSeconds: number;
  tpotMs: number;
  queuedRequests: number;
}

export interface ControlledPdReport {
  allocatedGpus: number;
  prefillGpus: number;
  decodeGpus: number;
  concurrentRequests: number;
  points: ControlledPdPoint[];
  sampled: boolean;
}

interface ControlledPdModel {
  allocatedGpus: number;
  prefillGpus: number;
  decodeGpus: number;
  concurrentRequests: number;
  outputTokens: number;
  prefillSeconds: number;
  transferSeconds: number;
  maxBatch: number;
  tokenSeconds: (batch: number) => number;
  fabricCapacity: (p: number, d: number) => number;
  itPowerAtUtilization: (utilization: number) => number;
}

function bisect(maximum: number, fits: (value: number) => boolean): number {
  let low = 0;
  let high = maximum;
  for (let step = 0; step < 40; step++) {
    const mid = (low + high) / 2;
    if (fits(mid)) low = mid;
    else high = mid;
  }
  return low;
}

/** Fixed population, zero think time, steady state. The stage cost model is shared with the workload simulator. */
export function solveControlledPd(model: ControlledPdModel): ControlledPdReport {
  const { allocatedGpus, prefillGpus, decodeGpus, concurrentRequests, outputTokens, prefillSeconds,
    transferSeconds, maxBatch, tokenSeconds, fabricCapacity, itPowerAtUtilization } = model;
  const splits: { p: number; d: number }[] = [];
  for (let p = 1; p * prefillGpus + decodeGpus <= allocatedGpus; p++) {
    const d = (allocatedGpus - p * prefillGpus) / decodeGpus;
    if (Number.isInteger(d)) splits.push({ p, d });
  }
  // Bound full fabric evaluations on very large pools. Include both ends of the feasible range.
  const sampled = splits.length > 11;
  const candidates = sampled
    ? Array.from({ length: 11 }, (_, index) => splits[Math.round(index * (splits.length - 1) / 10)]!)
    : splits;
  const stepTime = (batch: number) => tokenSeconds(Math.max(1, batch));
  const points = candidates.flatMap(({ p, d }) => {
    const prefillCapacity = p * 0.7 / prefillSeconds;
    const decodeCapacity = maxBatch * d / (stepTime(maxBatch) * outputTokens);
    const capacity = Math.min(prefillCapacity, decodeCapacity, fabricCapacity(p, d));
    if (!(capacity > 0 && Number.isFinite(capacity))) return [];
    const loadAt = (rps: number) => {
      // Invert decode goodput to find the mean batch occupancy needed at this request rate.
      const batch = bisect(maxBatch, b => b / stepTime(b) <= rps * outputTokens / d);
      const prefill = prefillSeconds / (1 - rps * prefillSeconds / p);
      return { inFlight: rps * (prefill + transferSeconds) + batch * d, tokenSeconds: stepTime(batch) };
    };
    const rate = loadAt(capacity).inFlight <= concurrentRequests ? capacity
      : bisect(capacity, rps => loadAt(rps).inFlight <= concurrentRequests);
    if (!(rate > 0)) return [];
    const load = loadAt(rate);
    // Capacity-relative stage loads share the same rack power curve, weighted by GPUs in each pool.
    const utilization = (p * prefillGpus * (rate / prefillCapacity)
      + d * decodeGpus * (rate / decodeCapacity)) / allocatedGpus;
    const averageItPowerKW = itPowerAtUtilization(utilization);
    const outputTokensPerSec = rate * outputTokens;
    return [{
      prefillReplicas: p, decodeReplicas: d, requestsPerSec: rate, outputTokensPerSec, averageItPowerKW,
      kWhPerMillionOutputTokens: averageItPowerKW * 1e6 / (3600 * outputTokensPerSec),
      cycleSeconds: concurrentRequests / rate, tpotMs: load.tokenSeconds * 1000,
      queuedRequests: Math.max(0, concurrentRequests - load.inFlight),
    }];
  });
  return { allocatedGpus, prefillGpus, decodeGpus, concurrentRequests, points, sampled };
}
