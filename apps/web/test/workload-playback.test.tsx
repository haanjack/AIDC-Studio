// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkloadPlayback } from '../src/panels/WorkloadPlayback.tsx';
import { useApp } from '../src/store/appStore.ts';

const original=useApp.getState();
afterEach(()=>{cleanup();vi.useRealTimers();useApp.setState(original);});

it('replays solved samples, pauses for inspection, and exposes training and checkpoint states',()=>{
  vi.useFakeTimers();
  useApp.setState({uiLocale:'en'});
  const trace=Array.from({length:60},(_,t)=>({
    t,powerKW:t===20?75:t===30?104:101,utilization:t===20?.05:.75,trainingComputeFraction:t===20?null:.65,
  }));
  const ui=render(<WorkloadPlayback trace={trace} designKW={200}/>);
  const cursor=()=>ui.container.querySelector('[data-chart-cursor]')?.getAttribute('data-chart-cursor');
  const play=ui.container.querySelector('[data-trace-play]')!;
  expect(cursor()).toBe('0');
  fireEvent.click(play);
  act(()=>vi.advanceTimersByTime(300));
  expect(cursor()).toBe('9');
  fireEvent.click(ui.getByRole('button',{name:/Jump to peak/}));
  act(()=>vi.advanceTimersByTime(300));
  expect(cursor()).toBe('30');
  expect(ui.container.textContent).toContain('104 kW');
  fireEvent.click(ui.getByRole('button',{name:/Checkpoint/}));
  expect(cursor()).toBe('20');
  expect(ui.getByText('Writing checkpoint')).toBeTruthy();
  fireEvent.change(ui.getByRole('slider'),{target:{value:'41'}});
  expect(cursor()).toBe('41');
  expect(ui.container.textContent).toContain('65%');
  fireEvent.click(play);
  act(()=>vi.advanceTimersByTime(1500));
  expect(cursor()).toBe('59');
  expect(play.textContent).toBe('Replay');
  fireEvent.click(play);
  expect(cursor()).toBe('0');
});

it('advances P/D generation and the power trace with the same replay cursor', () => {
  vi.useFakeTimers();
  useApp.setState({ uiLocale: 'en' });
  const trace = Array.from({ length: 12 }, (_, t) => ({ t, powerKW: 40 + t, utilization: 0.7 }));
  const ui = render(<WorkloadPlayback trace={trace} pdProduction={{
    offeredRequestsPerSec: 10, uncachedInputTokens: 20, outputTokens: 10,
    prefillRequestsPerSec: 9, networkRequestsPerSec: 5, decodeRequestsPerSec: 7,
    prefillSeconds: 1, transferSeconds: 1, decodeTokenSeconds: 0.1,
  }} />);
  const pd = ui.container.querySelector('[data-pd-production]')!;
  expect(pd.textContent).toContain('Generated output 0 tok/s');
  expect(pd.textContent).toContain('Network capacity');
  fireEvent.click(ui.getByRole('button', { name: 'Play' }));
  act(() => vi.advanceTimersByTime(200));
  const cursors = [...ui.container.querySelectorAll('[data-chart-cursor]')].map(el => el.getAttribute('data-chart-cursor'));
  expect(cursors).toEqual(['6', '6']);
  expect(pd.textContent).toContain('Generated output 50 tok/s');
  expect(pd.textContent).toContain('Uncached input processed 180 tok/s');
  fireEvent.change(ui.getByRole('slider'), { target: { value: '1' } });
  expect(pd.textContent).toContain('Generated output 0 tok/s');
  expect(ui.getByRole('button', { name: 'Play' })).toBeTruthy();
});
