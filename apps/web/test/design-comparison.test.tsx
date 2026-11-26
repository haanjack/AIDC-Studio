// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createEmptyProject, evaluateDesignComparison } from '@aidc/core';
import { afterEach, expect, it, vi } from 'vitest';
import { DesignComparison } from '../src/panels/DesignComparison.tsx';
import { useApp } from '../src/store/appStore.ts';
import type { DesignComparisonRequest, DesignComparisonResponse } from '../src/workers/designComparison.worker.ts';

const initial = useApp.getState();

afterEach(() => {
  cleanup();
  useApp.setState(initial);
  vi.unstubAllGlobals();
});

it('keeps the chosen designs and result across panel mounts without inserting a shared power limit', () => {
  const workers: TestWorker[] = [];
  class TestWorker {
    input?: DesignComparisonRequest;
    onmessage?: (event: { data: DesignComparisonResponse }) => void;
    terminate = vi.fn();
    constructor() { workers.push(this); }
    postMessage(input: DesignComparisonRequest) { this.input = input; }
  }
  vi.stubGlobal('Worker', TestWorker);
  const project = createEmptyProject();
  project.halls[0].facilityPowerBudgetKW = 1_000;
  useApp.setState({ project, uiLocale: 'en', serverOnline: false, hallId: project.halls[0].id, dirty: false });

  const first = render(<DesignComparison />);
  expect(first.getByLabelText<HTMLInputElement>('Shared power limit (kW)').value).toBe('');
  fireEvent.change(first.getByRole('combobox', { name: 'Design B' }), { target: { value: 'current' } });
  fireEvent.change(first.getByLabelText('Outdoor air (°C)'), { target: { value: '30' } });
  fireEvent.click(first.getByRole('button', { name: 'Run comparison' }));
  const worker = workers[0];
  const input = worker.input!;
  expect(input.conditions).toMatchObject({ outdoorC: 30, facilityLimitKW: undefined });

  first.unmount();
  expect(worker.terminate).not.toHaveBeenCalled();
  const result = evaluateDesignComparison(input.sides[0], input.conditions);
  act(() => worker.onmessage?.({ data: { results: [result, result] } }));

  const reopened = render(<DesignComparison />);
  expect(reopened.getByRole<HTMLSelectElement>('combobox', { name: 'Design B' }).value).toBe('current');
  expect(reopened.getByLabelText<HTMLInputElement>('Outdoor air (°C)').value).toBe('30');
  expect(reopened.getByRole('row', { name: /Applied facility power limit/ }).textContent).toContain('1,000 kW');
  expect(workers).toHaveLength(1);
});
