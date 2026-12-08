// @vitest-environment happy-dom
// Home (start) screen: what there is to reopen decides the order, and the full list reaches every project.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { useApp } from '../src/store/appStore.ts';
import { HomeScreen } from '../src/ui/HomeScreen.tsx';
import { useProjectDialog } from '../src/ui/ProjectMenu.tsx';

const initialState = useApp.getState();
const item = (n: number) => ({
  id: `p${n}`, name: `Project ${String(n).padStart(2, '0')}`, updatedAt: `2026-12-0${(n % 8) + 1}T00:00:00.000Z`,
  halls: 1, gpus: 0, itBudgetKW: 16000, client: 'Client A', site: 'Campus', savedBy: 'Kim',
});
const many = (count: number) => Array.from({ length: count }, (_, i) => item(i + 1));

beforeEach(() => {
  useApp.setState({
    project: { ...initialState.project, id: 'existing-project', name: 'Existing project' },
    projects: [], browserProjects: [], recentProjectIds: [], uiLocale: 'en', serverOnline: true, atHome: true, dataDirSettings: null, linkedProjectMissing: false,
  });
  useProjectDialog.setState({ dialog: null });
});

afterEach(() => {
  cleanup();
  useApp.setState(initialState);
  useProjectDialog.setState({ dialog: null });
});

const sections = (container: HTMLElement) => [...container.querySelectorAll('[data-home-section]')].map((s) => s.getAttribute('data-home-section'));
const rows = (container: HTMLElement) => [...container.querySelectorAll('.home-recent-item')];

describe('home screen', () => {
  it('first run: the start section leads with the tutorial as the guided path, and there is no recent section', () => {
    const { container, getByText } = render(<HomeScreen />);
    expect(container.querySelector('[data-home-screen]')?.getAttribute('data-home-state')).toBe('first-run');
    expect(sections(container)).toEqual(['start']);
    expect([...container.querySelectorAll('[data-home-card]')].map((card) => card.getAttribute('data-home-card'))).toEqual(['tutorial', 'empty', 'example']);
    expect(container.querySelectorAll('.btn.primary')).toHaveLength(0);
    expect(getByText(/No saved projects yet/)).toBeTruthy();
    expect(container.querySelector('.home-links button')?.textContent).toContain('Browser storage');
  });

  it('returning: the recent projects lead, and starting something else is one row with one filled button', () => {
    useApp.setState({ projects: many(4) });
    const { container } = render(<HomeScreen />);
    expect(sections(container)).toEqual(['recent', 'start']);
    expect(rows(container)).toHaveLength(4);
    expect(container.querySelector('[data-home-all]')).toBeNull();
    expect([...container.querySelectorAll('.btn.primary')].map((b) => b.textContent)).toEqual(['New project…']);
    expect(container.querySelectorAll('.home-card')).toHaveLength(0);
    expect([...container.querySelectorAll('[data-home-action]')].map((b) => b.getAttribute('data-home-action'))).toEqual(['empty', 'example', 'tutorial']);
    // a row says what an engineer scans it for, and leaves out a zero count
    expect(rows(container)[0].querySelector('.hint')?.textContent).toBe('1 hall · IT limit 16 MW · Client A · Campus · Kim');
    expect(container.querySelector('[data-home-section="recent"] .home-section-head')?.textContent).toContain('Create a copy from a file');
  });

  it('more projects than the recent list shows: a row leads into the full list, where search, Escape and focus behave', () => {
    useApp.setState({ projects: many(30) });
    const { container } = render(<HomeScreen />);
    expect(rows(container)).toHaveLength(5);
    expect(container.querySelector('[data-home-all]')?.textContent).toBe('View all projects… (30)');

    fireEvent.click(container.querySelector('[data-home-all]')!);
    const search = container.querySelector<HTMLInputElement>('[data-home-search] input')!;
    expect(document.activeElement).toBe(search);
    expect(rows(container)).toHaveLength(30);
    expect(container.querySelector('[data-home-section="recent"] h2')?.textContent).toBe('All projects (30)');
    expect(container.querySelector('[data-home-more]')).toBeNull();

    fireEvent.change(search, { target: { value: 'project 12' } });
    expect(rows(container).map((r) => r.querySelector('strong')?.textContent)).toEqual(['Project 12']);

    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(rows(container)).toHaveLength(0);
    expect(container.querySelector('[role="status"]')?.textContent).toBe('No projects match “zzz”');

    fireEvent.change(search, { target: { value: '' } });
    fireEvent.keyDown(search, { key: 'Escape' });          // nothing to clear: back to the recent list
    expect(container.querySelector('[data-home-search]')).toBeNull();
    expect(rows(container)).toHaveLength(5);
    expect(container.querySelector('[data-home-section="recent"] h2')?.textContent).toBe('Recent projects');
    expect(document.activeElement?.hasAttribute('data-home-all')).toBe(true);
  });

  it('the full list arrives fifty rows at a time, and a new search starts from the first rows again', () => {
    useApp.setState({ projects: many(120) });
    const { container } = render(<HomeScreen />);
    fireEvent.click(container.querySelector('[data-home-all]')!);
    const search = container.querySelector<HTMLInputElement>('[data-home-search] input')!;
    expect(rows(container)).toHaveLength(50);
    expect(container.querySelector('[data-home-more]')?.textContent).toBe('Show 70 more');
    fireEvent.click(container.querySelector('[data-home-more]')!);
    expect(rows(container)).toHaveLength(100);
    expect(container.querySelector('[data-home-more]')?.textContent).toBe('Show 20 more');
    fireEvent.click(container.querySelector('[data-home-more]')!);
    expect(rows(container)).toHaveLength(120);
    expect(container.querySelector('[data-home-more]')).toBeNull();

    fireEvent.change(search, { target: { value: 'Project 1' } });   // Project 10–19 and Project 100–120
    expect(rows(container)).toHaveLength(31);
    expect(container.querySelector('[data-home-more]')).toBeNull();

    fireEvent.keyDown(search, { key: 'Escape' });            // clears the query, the full list stays open at its first rows
    expect(search.value).toBe('');
    expect(container.querySelector('[data-home-search]')).not.toBeNull();
    expect(rows(container)).toHaveLength(50);
  });
});
