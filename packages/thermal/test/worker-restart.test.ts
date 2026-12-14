import { afterEach, describe, expect, it } from 'vitest';
import { resolveCatalog, setActiveCatalog } from '../../core/src/index.ts';
import { handleThermalWorkerMessage, type ThermalOptions, type ThermalWorkerResponse } from '../src/index.ts';
import { simpleHall } from './simple-hall.ts';

// Measured before this was seen to: starting a second run with the same `jobId` while the first was suspended at
// `yieldTick()` aborted the first run's controller, and when the first run resumed it posted
// `{ type: 'error', jobId, message: 'cancelled' }` under the shared `jobId` — telling the caller that the freshly
// started second run had failed.
afterEach(() => setActiveCatalog(null));

describe('handleThermalWorkerMessage job lifecycle', () => {
  it('restarting the same jobId suppresses stale cancelled/progress messages from the superseded run', async () => {
    const hall = simpleHall({ rackKW: 20, rackFlow: 1.5 });
    setActiveCatalog(resolveCatalog(hall.project, null));
    const messages: ThermalWorkerResponse[] = [];
    const jobId = 'shared-job-restart';

    let supersede!: () => void;
    const donePromise = new Promise<ThermalWorkerResponse>((resolve) => {
      let sawFirstProgress = false;
      const post = (msg: ThermalWorkerResponse) => {
        messages.push(msg);
        if (msg.type === 'done' && msg.result.options.supplyAirC === 30) resolve(msg);
        // run 1 has just reported progress and is about to suspend at its yield: start run 2 right behind it, in the same tick
        if (msg.type === 'progress' && !sawFirstProgress) { sawFirstProgress = true; supersede(); }
      };

      // Run 2 starts on the same jobId while Run 1 is suspended at its first yield: supply 30 °C, to its end (maxSteps 5)
      supersede = () => {
        handleThermalWorkerMessage({
          type: 'run',
          jobId,
          project: hall.project,
          options: { hallId: hall.hallId, cellSize: 0.5, supplyAirC: 30, maxSteps: 5, tolerance: 0 } as ThermalOptions,
        }, post);
      };

      // Run 1 (superseded): a coarse grid that would run to maxSteps 40, yielding at least once on the way.
      // It is told apart from run 2 by its supply temperature, 18 °C.
      handleThermalWorkerMessage({
        type: 'run',
        jobId,
        project: hall.project,
        options: { hallId: hall.hallId, cellSize: 0.5, supplyAirC: 18, maxSteps: 40, tolerance: 0 } as ThermalOptions,
      }, post);

    });

    const finalMsg = await donePromise;
    // Allow any lingering macrotasks from the aborted first run to flush
    await new Promise((r) => setTimeout(r, 30));

    expect(messages.filter((m) => m.type === 'error')).toEqual([]);
    // one done, and it is run 2's: not the superseded run's, had that one run on to its end
    expect(messages.filter((m) => m.type === 'done')).toHaveLength(1);
    expect(finalMsg.type).toBe('done');
    // the superseded run did not run on to its end: had it, it would have posted a second done (supply 18 °C)
    // the surviving run is the second one (coarser grid, supply 30 °C), not the aborted first
    if (finalMsg.type === 'done') {
      expect(finalMsg.result.options.supplyAirC).toBe(30);
      expect(finalMsg.result.grid.cellSize).toBe(0.5);
    }
    expect(messages.filter((m) => m.type === 'progress' && m.metrics.step > 30)).toEqual([]);
  });

  it('explicit cancel still posts a cancelled error and no done message', async () => {
    const hall = simpleHall({ rackKW: 20, rackFlow: 1.5 });
    setActiveCatalog(resolveCatalog(hall.project, null));
    const messages: ThermalWorkerResponse[] = [];
    const jobId = 'explicit-cancel-job';

    const errorPromise = new Promise<ThermalWorkerResponse>((resolve) => {
      const post = (msg: ThermalWorkerResponse) => {
        messages.push(msg);
        if (msg.type === 'error' || msg.type === 'done') resolve(msg);
      };

      handleThermalWorkerMessage({
        type: 'run',
        jobId,
        project: hall.project,
        options: { hallId: hall.hallId, cellSize: 0.25, supplyAirC: 20, maxSteps: 600, tolerance: 0 } as ThermalOptions,
      }, post);

      setTimeout(() => {
        handleThermalWorkerMessage({ type: 'cancel', jobId }, post);
      }, 0);
    });

    const msg = await errorPromise;
    await new Promise((r) => setTimeout(r, 30));

    expect(msg).toEqual({ type: 'error', jobId, message: 'cancelled' });
    expect(messages.filter((m) => m.type === 'done')).toEqual([]);
  });

  it('a real error on the active run still posts an error message', async () => {
    const hall = simpleHall({ rackKW: 20, rackFlow: 1.5 });
    setActiveCatalog(resolveCatalog(hall.project, null));
    const jobId = 'invalid-hall-job';

    const msg = await new Promise<ThermalWorkerResponse>((resolve) => {
      handleThermalWorkerMessage({
        type: 'run',
        jobId,
        project: hall.project,
        options: { hallId: 'no-such-hall', cellSize: 0.5 } as ThermalOptions,
      }, resolve);
    });

    expect(msg.type).toBe('error');
    if (msg.type === 'error') {
      expect(msg.jobId).toBe(jobId);
      expect(msg.message).toMatch(/hall not found/i);
    }
  });
});
