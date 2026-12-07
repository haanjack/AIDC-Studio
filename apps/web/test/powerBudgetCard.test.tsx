// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { createNvidiaReferenceProject, type Project } from '@aidc/core';
import { PowerBudgetCard } from '../src/panels/PowerBudgetCard.tsx';
import { useApp } from '../src/store/appStore.ts';

/**
 * The wiring the core tests cannot reach: result-kind branches, the production block, the warning
 * list and the apply path.
 *
 * `happy-dom` provides no `Worker`, so the card takes its documented `typeof Worker === 'undefined'`
 * fallback and solves synchronously on this thread. That is the point — the branches run against
 * the real solver rather than a stub, so a wrong branch cannot pass by mocking.
 */

const card = () => render(<PowerBudgetCard />).container.querySelector('[data-power-budget]')!;
const buttons = (el: Element) => [...el.querySelectorAll('button')];
/** The solve button is the first; cancel only exists while a worker job runs, which it never does here. */
const solve = (el: Element) => fireEvent.click(buttons(el)[0]);
const text = (el: Element) => el.textContent ?? '';

function setProject(edit: (p: Project) => void = () => {}) {
  const p = createNvidiaReferenceProject({ pods: 1 }).project;
  edit(p);
  useApp.setState({ project: p, hallId: p.halls[0]?.id ?? '' });
  return p;
}

afterEach(cleanup);

describe('PowerBudgetCard renders and solves', () => {
  it('a site with no hall still renders the card and says what to do', () => {
    // it used to return null, which hid the solver's `no-hall` answer exactly where it is needed
    setProject((p) => { p.halls = []; });
    const { container } = render(<PowerBudgetCard />);
    expect(container.querySelector('[data-power-budget-no-hall]')).toBeTruthy();
    // nothing to solve with, so no input and no solve button
    expect(container.querySelector('input')).toBeNull();
    expect(container.querySelectorAll('button').length).toBe(0);
  });

  it('shows the input and the hall picker before anything is solved', () => {
    setProject();
    const el = card();
    expect(el).toBeTruthy();
    expect(el.querySelector('input')).toBeTruthy();
    expect(el.querySelector('select')).toBeTruthy();
    // nothing solved yet, so no proposal and no production block
    expect(el.querySelector('[data-power-budget-production]')).toBeNull();
  });

  it('solves at the default 20 MW and renders the proposal with its production block', () => {
    setProject();
    const el = card();
    solve(el);
    const prod = el.querySelector('[data-power-budget-production]');
    expect(prod).toBeTruthy();
    // a Stat per reported quantity: training days, training throughput, inference, tokens/kWh, gpus/MW
    expect(prod!.querySelectorAll('.grid-3 > *').length).toBeGreaterThanOrEqual(4);
    // the training run is a real decimal figure, not a placeholder
    expect(text(prod!)).toMatch(/\d+\.\d/);
    // Both gpus-per-MW denominators are named, and they are DIFFERENT numbers. Picked by POSITION:
    // it is the last stat and the only unconditional one, whereas finding it by the '·' separator
    // would have matched the tokens-per-kWh stat, which renders earlier and carries '·' too.
    const stats = [...prod!.querySelectorAll('.grid-3 > *')];
    const perMw = text(stats.at(-1)!);
    expect(perMw).toContain('·');
    const nums = (perMw.match(/[\d,]+(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, '')));
    expect(nums.length).toBeGreaterThanOrEqual(2);
    expect(new Set(nums).size).toBeGreaterThan(1);
  });

  it('carries the demand-limited warning through from the core', () => {
    setProject();
    const el = card();
    solve(el);
    expect(el.querySelector('[data-power-budget-warning="inference-demand-limited"]')).toBeTruthy();
  });

  it('requires a fresh solve after the available power changes', () => {
    setProject();
    useApp.setState({ uiLocale: 'en' });
    const el = card();
    const view = within(el as HTMLElement);
    const solveButton = view.getByRole('button', { name: 'Solve' });
    const apply = { name: 'Apply to project' };

    fireEvent.click(solveButton);
    expect(view.getByRole('button', apply)).toBeTruthy();
    expect(view.getByText(/of 21\.05 MVA firm/)).toBeTruthy();

    const input = view.getByRole('spinbutton', { name: 'Available power' });
    fireEvent.change(input, { target: { value: '8' } });
    fireEvent.blur(input);

    expect(view.getByRole('status').textContent).toContain('The inputs changed');
    expect(view.queryByRole('button', apply)).toBeNull();
    expect(view.queryByText(/of 21\.05 MVA firm/)).toBeNull();
    expect((solveButton as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(solveButton);
    expect(view.queryByRole('status')).toBeNull();
    expect(view.getByText(/of 8\.42 MVA firm/)).toBeTruthy();
    expect(view.getByRole('button', apply)).toBeTruthy();
  });

  it('says so when the project has no workload, instead of inventing one', () => {
    setProject((p) => { p.workloads = []; });
    const el = card();
    solve(el);
    const prod = el.querySelector('[data-power-budget-production]');
    expect(prod).toBeTruthy();
    // the block is still there, but it reports the absence rather than numbers
    expect(prod!.querySelector('.grid-3')).toBeNull();
  });
});

describe('PowerBudgetCard reports each result kind as itself', () => {
  it('a site with no utility feed is a no-feeds answer, not a failure', () => {
    setProject((p) => { p.site.utility = []; });
    const el = card();
    solve(el);
    // no proposal, and no production block: the card explains instead
    expect(el.querySelector('[data-power-budget-production]')).toBeNull();
    // the intro hint plus a second one carrying the no-feeds explanation
    expect(el.querySelectorAll('p.hint').length).toBeGreaterThanOrEqual(2);
  });

  it('applies a solved proposal through the store, in one undo step', () => {
    setProject();
    const before = useApp.getState().project;
    const el = card();
    solve(el);
    const apply = buttons(el).at(-1)!;
    fireEvent.click(apply);
    const after = useApp.getState().project;
    expect(after).not.toBe(before);
    // applying writes the feeds the proposal named
    expect(after.site.utility.every((f) => f.capacityMVA > 0)).toBe(true);
  });
});
