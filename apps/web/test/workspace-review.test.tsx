// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useWorkspaceReview } from '../src/app/workspaceReview.ts';
import type { PageId } from '../src/store/appStore.ts';

const order: readonly PageId[] = ['overview', 'layout', 'workload', 'cooling'];

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it('tracks opened and explicitly reviewed pages and suggests the next unreviewed workspace', () => {
  const { result, rerender } = renderHook(
    ({ page }: { page: PageId }) => useWorkspaceReview('test', page, true, order),
    { initialProps: { page: 'layout' } },
  );

  expect(result.current.pages).toEqual({ layout: 'opened' });
  expect(result.current.position).toBe(2);
  expect(result.current.reviewed).toBe(0);

  rerender({ page: 'workload' });
  act(() => result.current.toggleReviewed());
  expect(result.current.pages.workload).toBe('reviewed');

  rerender({ page: 'layout' });
  expect(result.current.next).toBe('cooling');
  act(() => result.current.toggleReviewed());
  expect(result.current.reviewed).toBe(2);
  act(() => result.current.toggleReviewed());
  expect(result.current.pages.layout).toBe('opened');
  expect(result.current.reviewed).toBe(1);
});

it('restores progress and the last workspace while isolating projects and skipping loading visits', () => {
  const first = renderHook(() => useWorkspaceReview('first', 'cooling', true, order));
  act(() => first.result.current.toggleReviewed());
  first.unmount();

  const next = renderHook(
    ({ id, active }: { id: string; active: boolean }) => useWorkspaceReview(id, 'overview', active, order),
    { initialProps: { id: 'second', active: false } },
  );
  expect(next.result.current.pages).toEqual({});
  next.rerender({ id: 'first', active: true });
  expect(next.result.current.pages).toEqual({ overview: 'opened', cooling: 'reviewed' });
  expect(next.result.current.resume).toBe('cooling');
  next.rerender({ id: 'second', active: true });
  expect(next.result.current.pages).toEqual({ overview: 'opened' });
  expect(next.result.current.resume).toBeUndefined();
});
