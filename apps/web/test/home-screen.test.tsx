// @vitest-environment happy-dom
// Home (start) screen: what there is to reopen decides the order, and the full list reaches every project.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { useApp } from '../src/store/appStore.ts';
import { formatDate } from '../src/i18n/index.ts';
import { HomeScreen } from '../src/ui/HomeScreen.tsx';
import { useProjectDialog } from '../src/ui/ProjectMenu.tsx';
import { api } from '../src/app/api.ts';
import { listBrowserProjects, writeProjectDraft } from '../src/app/projectDrafts.ts';

const initialState = useApp.getState();
const item = (n: number) => ({
  id: `p${n}`, name: `Project ${String(n).padStart(2, '0')}`, updatedAt: `2026-12-0${(n % 8) + 1}T00:00:00.000Z`,
  halls: 1, gpus: 0, itBudgetKW: 16000, client: 'Client A', site: 'Campus', savedBy: 'Kim',
});
const many = (count: number) => Array.from({ length: count }, (_, i) => item(i + 1));
/** The window the tests run in (happy-dom starts them at 1024×768, which has no room for the hall plan's frame). */
const setWindow = (width: number, height: number) =>
  (window as unknown as { happyDOM: { setViewport: (size: { width: number; height: number }) => void } }).happyDOM.setViewport({ width, height });
/** The window changing under a screen that is up: what React does with it is flushed here, effects and the updates they make — a
 *  sleep after it let the screen be asked before that was done, under the load of a whole run. */
const resize = (width: number, height: number) => act(() => setWindow(width, height));

beforeEach(() => {
  setWindow(1600, 1000);
  // the hall plan fetches the project at the top of the list when the server is online; there is no server here
  vi.spyOn(api, 'getProject').mockRejectedValue(new Error('no server in this test'));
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
  vi.restoreAllMocks();
  localStorage.clear();
  setWindow(1024, 768);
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
    expect([...container.querySelectorAll('.btn.primary')].map((b) => b.textContent)).toEqual(['Open']);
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

  it('the project rows share one tab stop, the arrow keys move it, and each row names itself', () => {
    useApp.setState({ projects: many(4) });
    const { container } = render(<HomeScreen />);
    const [first, second, third, fourth] = [...container.querySelectorAll<HTMLButtonElement>('.home-recent-item')];
    expect(container.querySelector('.home-recent')?.getAttribute('aria-label')).toBe('4 projects');
    // newest saved first: the fixture dates rise with the number
    expect(first.getAttribute('aria-label')).toMatch(/^Preview Project 04 — 1 hall · IT limit 16 MW · Client A · Campus · Kim · /);
    expect([first, second, third, fourth].map((row) => row.tabIndex)).toEqual([0, -1, -1, -1]);
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    expect([first, second, third, fourth].map((row) => row.tabIndex)).toEqual([-1, 0, -1, -1]);
    fireEvent.keyDown(second, { key: 'End' });
    expect(document.activeElement).toBe(fourth);
    fireEvent.keyDown(fourth, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(third);
    fireEvent.keyDown(third, { key: 'Home' });
    expect(document.activeElement).toBe(first);
  });

  it('offline: the screen says so, the ways of starting a project wait for the server, and a browser copy keeps its counts', () => {
    useApp.setState({
      serverOnline: false,
      browserProjects: [{ id: 'b1', name: 'Browser only', updatedAt: '2026-12-01T00:00:00.000Z', halls: 1, gpus: 8, kind: 'copy', savedAttempt: 's1' }],
    });
    const { container } = render(<HomeScreen />);
    const banner = container.querySelector('[data-home-offline]');
    expect(banner?.getAttribute('role')).toBe('status');
    expect(banner?.textContent).toContain("The server can't be reached");
    const row = container.querySelector<HTMLButtonElement>('[data-home-recent="b1"]')!;
    expect(row.querySelector('.home-badge')?.textContent).toBe('Only in this browser');
    expect(row.querySelector('.hint')?.textContent).toBe('1 hall · 8 accelerators');
    expect(row.getAttribute('aria-label')).toMatch(/^Preview Browser only — 1 hall · 8 accelerators · Only in this browser · /);
    for (const action of ['empty', 'example']) {
      const button = container.querySelector<HTMLButtonElement>(`[data-home-action="${action}"]`)!;
      expect(button.disabled).toBe(true);
      expect(button.getAttribute('aria-describedby')).toBe('home-offline');
    }
    expect(container.querySelector<HTMLButtonElement>('[data-home-action="tutorial"]')!.disabled).toBe(false);
  });

  it('offline on a first run: the tutorial and a file still work, the two project templates wait', () => {
    useApp.setState({ serverOnline: false });
    const { container } = render(<HomeScreen />);
    expect(container.querySelector('[data-home-offline]')).not.toBeNull();
    expect(container.querySelector('.home-first-run')).toBeNull();
    const disabled = [...container.querySelectorAll<HTMLButtonElement>('[data-home-card]')].map((card) => `${card.dataset.homeCard}:${card.disabled}`);
    expect(disabled).toEqual(['tutorial:false', 'empty:true', 'example:true']);
  });

  it('N starts a project and O opens a file while the start screen has the focus; typing in the search is left alone', () => {
    useApp.setState({ projects: many(30) });
    const { container } = render(<HomeScreen />);
    const row = container.querySelector<HTMLButtonElement>('.home-recent-item')!;
    row.focus();
    fireEvent.keyDown(row, { code: 'KeyN' });
    expect(useProjectDialog.getState().dialog).toMatchObject({ kind: 'newWith', start: 'empty' });
    useProjectDialog.setState({ dialog: null });
    const pick = vi.spyOn(container.querySelector<HTMLInputElement>('input[type="file"]')!, 'click');
    fireEvent.keyDown(row, { code: 'KeyO' });
    expect(pick).toHaveBeenCalledTimes(1);

    useProjectDialog.setState({ dialog: null });
    fireEvent.click(container.querySelector('[data-home-all]')!);
    const search = container.querySelector<HTMLInputElement>('[data-home-search] input')!;
    fireEvent.keyDown(search, { code: 'KeyN' });                      // a letter typed into the search stays a letter
    expect(useProjectDialog.getState().dialog).toBeNull();
  });
});

// The hall plan beside the list: the 2D view's scene and palette, drawn small.
describe('home hall plan', () => {
  it('selects the matching plan without opening until Open is pressed', async () => {
    const openProject = vi.fn();
    const a = { ...item(1), id: 'selected-a' }, b = { ...item(2), id: 'selected-b' };
    vi.mocked(api.getProject).mockImplementation(async id => ({ ...initialState.project, id }));
    useApp.setState({ projects: [a, b], openProject });
    const { container } = render(<HomeScreen />);
    const row = container.querySelector('[data-home-recent="selected-a"]')!;
    const open = container.querySelector('[data-home-open]');
    fireEvent.click(row);
    expect(container.querySelectorAll('[data-home-open]')).toHaveLength(1);
    expect(container.querySelector('[data-home-open]')).toBe(open);
    expect(row.getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => expect(container.querySelector('[data-home-plan="selected-a"]')).not.toBeNull());
    expect(openProject).not.toHaveBeenCalled();
    fireEvent.click(container.querySelector('[data-home-open="selected-a"]')!);
    expect(openProject).toHaveBeenCalledWith(a.id, { name: a.name });
  });

  const settle = async () => { for (let i = 0; i < 6; i++) await new Promise<void>((resolve) => setTimeout(resolve, 30)); };

  it('a first run shows the example hall that sits under the start screen, and says it is an example', async () => {
    const { container } = render(<HomeScreen />);
    // The frame is part of the first paint, so the column beside it keeps its place; the plan fills the frame after it.
    const frame = container.querySelector<HTMLElement>('.home-plan');
    expect(frame).not.toBeNull();
    expect(frame!.dataset.homePlanState).toBe('loading');
    expect(frame!.querySelector('svg')).toBeNull();
    await settle();
    const plan = container.querySelector<HTMLElement>('[data-home-plan="example"]');
    expect(plan).not.toBeNull();
    expect(plan!.dataset.homePlanState).toBe('drawn');
    expect(plan!.querySelectorAll('svg rect').length).toBeGreaterThan(50);
    expect(plan!.querySelector('svg')?.getAttribute('role')).toBe('img');
    expect(plan!.querySelector('figcaption')?.textContent).toMatch(/^Example design — hall plan · /);
    expect(container.querySelector('[data-home-screen]')?.querySelector('[data-home-section="start"]')).not.toBeNull();
  });

  it('a returning user sees the plan of the project at the top of the list, read from the browser copy when the server is away', async () => {
    const spy = vi.spyOn(api, 'getProject');
    const copy = { ...structuredClone(initialState.project), id: 'b1', name: 'Browser only', equipment: initialState.project.equipment.slice(0, 40) };
    await writeProjectDraft(copy, null, { pendingCreation: true, recoveryLabel: 'copy' });
    const entry = (await listBrowserProjects()).find((item) => item.id === 'b1')!;
    useApp.setState({ serverOnline: false, browserProjects: [entry] });
    const { container } = render(<HomeScreen />);
    await settle();
    const plan = container.querySelector<HTMLElement>('[data-home-plan="b1"]');
    expect(plan).not.toBeNull();
    expect(plan!.querySelector('figcaption')?.textContent).toMatch(/^Browser only · /);
    expect(spy).not.toHaveBeenCalled();
  });

  it('a project at the top of the list that cannot be read leaves no empty frame beside the list', async () => {
    useApp.setState({ projects: [item(1)] });
    const { container } = render(<HomeScreen />);
    expect(container.querySelector('.home-plan')).not.toBeNull();             // waiting to be read
    await settle();
    expect(container.querySelector('.home-plan')).toBeNull();
  });
});

describe('the hall plan and the window', () => {
  const settle = async () => { for (let i = 0; i < 6; i++) await new Promise<void>((resolve) => setTimeout(resolve, 30)); };

  it('on a window without room for the frame the plan is neither read nor drawn', async () => {
    const spy = vi.mocked(api.getProject);
    setWindow(1024, 768);
    useApp.setState({ projects: [item(1)] });
    const { container } = render(<HomeScreen />);
    await settle();
    expect(container.querySelector('.home-plan')).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it('when the window grows into room, the plan is read and drawn', async () => {
    setWindow(1024, 768);
    const { container } = render(<HomeScreen />);
    expect(container.querySelector('.home-plan')).toBeNull();
    resize(1600, 1000);
    await waitFor(() => expect(container.querySelector<HTMLElement>('[data-home-plan="example"]')?.dataset.homePlanState).toBe('drawn'));
    expect(container.querySelector('[data-home-plan="example"]')!.querySelectorAll('svg rect').length).toBeGreaterThan(50);
  });
});

describe('home rows', () => {
  it('counts accelerators in thousands, and says how long ago the project was saved with the exact time on the row', () => {
    const savedAt = new Date(Date.now() - 3 * 60_000).toISOString();
    useApp.setState({ projects: [{ ...item(1), gpus: 6912, savedAt }] });
    const { container } = render(<HomeScreen />);
    const row = rows(container)[0];
    const exact = formatDate('en', savedAt);
    expect(row.querySelector('.hint')?.textContent).toContain('6,912 accelerators');
    const time = row.querySelector('time')!;
    expect(time.textContent).toBe('3 minutes ago');
    expect(time.getAttribute('title')).toBe(exact);
    // assistive technology does not hover: the exact time stays in the row's name
    expect(row.getAttribute('aria-label')).toContain(exact);
  });
});

describe('the recent list and the window height', () => {
  it('on a window shorter than 960px the list keeps to five rows, and the rest wait behind "View all projects"', () => {
    setWindow(1600, 900);
    useApp.setState({ projects: many(8) });
    const { container } = render(<HomeScreen />);
    expect(rows(container)).toHaveLength(5);
    expect(container.querySelector('[data-home-all]')?.textContent).toBe('View all projects… (8)');
  });

  it('on a taller window the eight the recent record keeps are all shown', () => {
    setWindow(1600, 1000);
    useApp.setState({ projects: many(8) });
    const { container } = render(<HomeScreen />);
    expect(rows(container)).toHaveLength(8);
    expect(container.querySelector('[data-home-all]')).toBeNull();
  });

  it('the list follows the window while the screen is open, and the focus survives the row it was on leaving the list', () => {
    setWindow(1600, 1000);
    useApp.setState({ projects: many(8) });
    const { container } = render(<HomeScreen />);
    const row = (index: number) => container.querySelectorAll<HTMLButtonElement>('[data-home-recent]')[index];
    const list = container.querySelector('.home-recent')!;
    // End moves the list's one tab stop to its last row, the eighth
    row(0).focus();
    fireEvent.keyDown(list, { key: 'End' });
    expect(document.activeElement).toBe(row(7));
    resize(1600, 800);
    expect(rows(container)).toHaveLength(5);
    // the eighth row is gone: the focus is on the row that took over the tab stop, not lost to the page
    expect(document.activeElement).toBe(row(0));
    expect(row(0).tabIndex).toBe(0);
    fireEvent.keyDown(list, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row(1));
    resize(1600, 1000);
    expect(rows(container)).toHaveLength(8);
    expect(document.activeElement).toBe(row(1));
    expect(row(1).tabIndex).toBe(0);
    expect(container.querySelector('[data-home-all]')).toBeNull();
  });
});
