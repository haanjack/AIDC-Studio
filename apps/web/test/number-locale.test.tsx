// @vitest-environment happy-dom
// A number is grouped as the interface language groups it. `x.toLocaleString()` without a locale follows the browser — the
// locale of the visitor's operating system — so on a browser set to German, French or Swedish these counts read "6.912" or
// "6 912" while the rest of the interface (fmtInt: ko-KR / en-US) reads "6,912". The interface now names its locale everywhere
// (fmtNum); a guard next to the i18n tests keeps it so.
//
// The test stands in for such a browser: a call of toLocaleString without a locale is answered as a German browser would.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { createNvidiaReferenceProject, findCatalogItem } from '@aidc/core';
import { fmtNum } from '../src/app/format.ts';
import { LayoutInstalledSummary } from '../src/panels/LayoutReview.tsx';
import { useApp } from '../src/store/appStore.ts';

const initial = useApp.getState();
const native = Number.prototype.toLocaleString;

/** a browser whose locale groups thousands with a dot */
function germanBrowser() {
  return vi.spyOn(Number.prototype, 'toLocaleString').mockImplementation(function (this: number, locales?: string | string[], options?: Intl.NumberFormatOptions) {
    return native.call(this, locales ?? 'de-DE', options);
  });
}

beforeEach(() => {
  const project = createNvidiaReferenceProject().project;
  useApp.setState({ ...initial, bootStatus: 'ready', uiLocale: 'en', serverOnline: false, atHome: false, page: 'layout', project, hallId: project.halls[0].id });
});
afterEach(() => { cleanup(); useApp.setState(initial); vi.restoreAllMocks(); });

it('fmtNum names the interface locale, so the locale of the browser does not decide', () => {
  const spy = germanBrowser();
  // the browser of this test groups with a dot …
  expect((6912).toLocaleString()).toBe('6.912');
  // … and the interface still groups with a comma
  expect(fmtNum(6912)).toBe('6,912');
  expect(spy.mock.calls.at(-1)?.[0]).toBe('en-US');
  useApp.setState({ uiLocale: 'ko' });
  expect(fmtNum(6912)).toBe('6,912');
  expect(spy.mock.calls.at(-1)?.[0]).toBe('ko-KR');
  // what toLocaleString always showed: grouped, with up to three fraction digits
  expect(fmtNum(1234.5)).toBe('1,234.5');
  expect(fmtNum(0.125)).toBe('0.125');
});

it('the installed summary of the layout review groups its counts like the rest of the interface on such a browser', () => {
  germanBrowser();
  const hall = useApp.getState().project.halls[0];
  const gpusOf = (rack: { catalogId: string; meta?: Record<string, unknown> }) => (findCatalogItem(rack.catalogId)?.compute?.gpus ?? 0);
  const installed = useApp.getState().project.equipment.filter((e) => e.hallId === hall.id);
  const compute = installed.filter((e) => typeof e.meta?.computeSlot !== 'string' && gpusOf(e) > 0);
  const gpus = compute.reduce((sum, e) => sum + gpusOf(e), 0);
  expect(gpus).toBeGreaterThan(999);
  const text = render(<LayoutInstalledSummary hall={hall} />).container.querySelector('[data-layout-installed]')!.textContent ?? '';
  // as the interface groups it …
  expect(text).toContain(`GPU${fmtNum(gpus)}`);
  // … and not as this browser would: "6.912"
  expect(text).not.toContain((6912).toLocaleString());
  expect(text).not.toMatch(/\d\.\d{3}(?!\d)/);
});
