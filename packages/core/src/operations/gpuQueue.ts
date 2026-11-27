export interface GpuQueueJob {
  id: string;
  name: string;
  gpus: number;
  arrivalSec: number;
  runSec: number;
  priority: 'urgent' | 'normal';
}

export interface GpuCapacityPoint {
  second: number;
  gpus: number;
}

export interface GpuQueueOutcome {
  id: string;
  firstStartSec: number | null;
  finishSec: number | null;
  waitSec: number;
  executedSec: number;
  pauses: number;
  state: 'not-arrived' | 'waiting' | 'running' | 'finished';
}

export const MAX_GPU_QUEUE_JOBS = 100;
const whole = (value: number, minimum = 0) => Number.isSafeInteger(value) && value >= minimum;

/** Replays whole-GPU jobs in one pool. Priority wins, then arrival order. Paused work resumes from its last progress. */
export function replayGpuQueue(jobs: readonly GpuQueueJob[], capacity: readonly GpuCapacityPoint[], durationSec: number): GpuQueueOutcome[] {
  if (!whole(durationSec, 1) || capacity[0]?.second !== 0 || capacity.some((point, index) =>
    !whole(point.second) || point.second > durationSec || !whole(point.gpus) || (index > 0 && point.second <= capacity[index - 1].second))) {
    throw new Error('queue-capacity');
  }
  if (jobs.length > MAX_GPU_QUEUE_JOBS || new Set(jobs.map(job => job.id)).size !== jobs.length || jobs.some(job =>
    !job.id || !job.name.trim() || job.name.length > 120 || !whole(job.gpus, 1) || !whole(job.arrivalSec) || !whole(job.runSec, 1)
    || !['urgent', 'normal'].includes(job.priority))) throw new Error('queue-jobs');

  const states = jobs.map(job => ({ job, remaining: job.runSec, running: false, firstStartSec: null as number | null,
    finishSec: null as number | null, pauses: 0 }));
  const ordered = [...states].sort((a, b) => Number(b.job.priority === 'urgent') - Number(a.job.priority === 'urgent')
    || a.job.arrivalSec - b.job.arrivalSec);
  let second = 0;
  let point = 0;
  while (second < durationSec) {
    if (capacity[point + 1]?.second === second) point++;
    let next = capacity[point + 1]?.second ?? durationSec;
    let free = capacity[point].gpus;
    const running: typeof states = [];
    for (const state of ordered) {
      if (!state.remaining) continue;
      const { job } = state;
      if (job.arrivalSec > second) {
        next = Math.min(next, job.arrivalSec);
        continue;
      }
      const selected = job.gpus <= free;
      if (state.running && !selected) state.pauses++;
      state.running = selected;
      if (selected) {
        state.firstStartSec ??= second;
        free -= job.gpus;
        running.push(state);
        next = Math.min(next, second + state.remaining);
      }
    }
    for (const state of running) {
      state.remaining -= next - second;
      if (!state.remaining) {
        state.finishSec = next;
        state.running = false;
      }
    }
    second = next;
  }

  return states.map(({ job, remaining, running, firstStartSec, finishSec, pauses }) => {
    const executedSec = job.runSec - remaining;
    const waitSec = Math.max(0, (finishSec ?? durationSec) - job.arrivalSec - executedSec);
    return { id: job.id, firstStartSec, finishSec, pauses, waitSec, executedSec,
      state: finishSec !== null ? 'finished' : job.arrivalSec > durationSec ? 'not-arrived' : running ? 'running' : 'waiting' };
  });
}
