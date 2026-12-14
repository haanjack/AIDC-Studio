import {afterEach, describe, expect, it, vi} from 'vitest';
import {buildLater, pendingBuilds} from '../../web/src/viewer/modelQueue.ts';

afterEach(() => { vi.useRealTimers(); });

describe('builds asked for, one a task', () => {
  it('run in the order asked, one a task, and the page gets a turn between each', () => {
    vi.useFakeTimers();
    const ran: number[] = [];
    const cancel = [buildLater(() => ran.push(1)), buildLater(() => ran.push(2)), buildLater(() => ran.push(3))];
    expect(ran).toEqual([]);                      // not where they were asked for
    expect(pendingBuilds()).toBe(3);
    vi.runOnlyPendingTimers();         // the next task
    expect(ran).toEqual([1]);                     // one: then the task is over
    expect(vi.getTimerCount()).toBe(1);           // the next is asked for a task of its own
    vi.runOnlyPendingTimers();         // the next task
    expect(ran).toEqual([1, 2]);
    vi.runOnlyPendingTimers();         // the next task
    expect(ran).toEqual([1, 2, 3]);
    expect(pendingBuilds()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);           // nothing left to run
    expect(cancel.every(cancel => typeof cancel === 'function')).toBe(true);
  });

  it('a request taken back is skipped when its turn comes, and the others still run', () => {
    vi.useFakeTimers();
    const ran: string[] = [];
    buildLater(() => ran.push('first'));
    const takeBack = buildLater(() => ran.push('gone'));
    buildLater(() => ran.push('last'));
    takeBack();
    takeBack();                                   // twice does no harm
    vi.runAllTimers();
    expect(ran).toEqual(['first', 'last']);
    expect(pendingBuilds()).toBe(0);
  });

  it('a build that throws does not stop the ones after it', () => {
    vi.useFakeTimers();
    const ran: string[] = [];
    buildLater(() => ran.push('first'));
    buildLater(() => { throw new Error('a model could not be made'); });
    buildLater(() => ran.push('last'));
    expect(() => vi.runAllTimers()).toThrow('a model could not be made');
    vi.runAllTimers();
    expect(ran).toEqual(['first', 'last']);
    expect(pendingBuilds()).toBe(0);
  });

  it('asked for while one runs, a build waits its turn', () => {
    vi.useFakeTimers();
    const ran: string[] = [];
    buildLater(() => {
      ran.push('first');
      buildLater(() => ran.push('asked for inside the first'));
    });
    vi.runOnlyPendingTimers();         // the next task
    expect(ran).toEqual(['first']);
    vi.runOnlyPendingTimers();         // the next task
    expect(ran).toEqual(['first', 'asked for inside the first']);
  });
});
