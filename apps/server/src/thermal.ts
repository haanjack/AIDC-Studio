import { Worker } from 'node:worker_threads';
import { DEFAULTS } from './paths.ts';
import { workerExecArgv } from './worker-exec-argv.ts';

export class ThermalNotReadyError extends Error {
  statusCode = 501;
}

type Msg = { type: 'progress'; step?: number } | { type: 'done'; result: unknown } | { type: 'not-ready' } | { type: 'error'; message: string };

const MIN_THERMAL_TIMEOUT_MS = 1_000;
const MAX_THERMAL_TIMEOUT_MS = 10 * 60_000;
const MAX_CONCURRENT_THERMAL_JOBS = 2;
let activeThermalJobs = 0;
const activeThermalWorkers = new Set<Worker>();

/** Terminate all in-flight thermal workers (invoked during Fastify server shutdown). */
export async function closeAllThermalJobs(): Promise<void> {
  const workers = [...activeThermalWorkers];
  activeThermalWorkers.clear();
  await Promise.allSettled(workers.map((w) => w.terminate()));
}

/** Run the thermal solver in a worker thread. */
export function runThermalJob(
  project: unknown,
  options: unknown,
  timeoutMs = MAX_THERMAL_TIMEOUT_MS,
  modulePath = DEFAULTS.thermalModule,
  library?: unknown,
  signal?: AbortSignal,
): Promise<unknown> {
  if (signal?.aborted) {
    return Promise.reject(Object.assign(new Error('thermal job cancelled'), { statusCode: 499 }));
  }
  if (activeThermalJobs >= MAX_CONCURRENT_THERMAL_JOBS) {
    return Promise.reject(Object.assign(new Error('Too many thermal simulations are already running; try again shortly.'), { statusCode: 503 }));
  }
  const safeTimeout = Number.isFinite(timeoutMs) ? Math.min(MAX_THERMAL_TIMEOUT_MS, Math.max(MIN_THERMAL_TIMEOUT_MS, Math.floor(timeoutMs))) : MAX_THERMAL_TIMEOUT_MS;
  activeThermalJobs++;
  return new Promise((resolvePromise, reject) => {
    let settled = false;
    let worker: Worker;
    try {
      worker = new Worker(new URL('./thermal-worker.ts', import.meta.url), {
        workerData: { project, options, modulePath, library: library ?? null },
        execArgv: workerExecArgv(),
      });
      activeThermalWorkers.add(worker);
    } catch (e) {
      activeThermalJobs--;
      reject(e);
      return;
    }
    const finish = () => {
      if (settled) return false;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      activeThermalWorkers.delete(worker);
      activeThermalJobs = Math.max(0, activeThermalJobs - 1);
      void worker.terminate();
      return true;
    };
    const onAbort = () => {
      if (finish()) reject(Object.assign(new Error('thermal job cancelled'), { statusCode: 499 }));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      if (finish()) reject(Object.assign(new Error(`thermal job timed out after ${safeTimeout} ms`), { statusCode: 504 }));
    }, safeTimeout);
    worker.on('message', (m: Msg) => {
      if (m.type === 'done') {
        if (finish()) resolvePromise(m.result);
      } else if (m.type === 'not-ready') {
        if (finish()) reject(new ThermalNotReadyError('thermal solver not available yet (packages/thermal exports no runThermal)'));
      } else if (m.type === 'error') {
        if (finish()) reject(new Error(m.message));
      }
    });
    worker.on('error', (e) => {
      if (finish()) reject(e);
    });
    worker.on('exit', (code) => {
      if (finish()) reject(new Error(`thermal worker exited unexpectedly (code ${code})`));
    });
  });
}

function isTypedArray(v: unknown): v is ArrayBufferView {
  return ArrayBuffer.isView(v) && !(v instanceof DataView);
}

const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');

/** JSON-safe encoding of a ThermalResult: typed arrays → base64 (little-endian). */
export function encodeThermalResult(result: unknown): Record<string, unknown> {
  const r = (result ?? {}) as Record<string, unknown>;
  const temperature = r.T ?? r.temperature;
  const velocity = r.vel ?? r.velocity;
  const solid = r.solid;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) {
    if (['T', 'temperature', 'vel', 'velocity', 'solid'].includes(k)) continue;
    if (k === 'blockedFaces' && v && typeof v === 'object') {
      const bf = v as Record<string, unknown>;
      out[k] = {
        x: isTypedArray(bf.x) ? b64(bf.x) : null,
        y: isTypedArray(bf.y) ? b64(bf.y) : null,
        z: isTypedArray(bf.z) ? b64(bf.z) : null,
      };
      continue;
    }
    out[k] = isTypedArray(v) ? { base64: b64(v), type: v.constructor.name } : v;
  }
  out.encoding = {
    temperature: 'Float32Array little-endian, index = i + nx*(j + ny*k)',
    velocity: 'Float32Array little-endian, xyz interleaved per cell',
    solid: 'Uint8Array',
    ...(out.blockedFaces ? { blockedFaces: 'Uint8Array base64 per axis (x, y, z)' } : {}),
  };
  out.temperature = isTypedArray(temperature) ? b64(temperature) : null;
  out.velocity = isTypedArray(velocity) ? b64(velocity) : null;
  out.solid = isTypedArray(solid) ? b64(solid) : null;
  return out;
}
