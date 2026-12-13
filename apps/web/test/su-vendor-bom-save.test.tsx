// @vitest-environment happy-dom
// A saved SU definition can carry a vendor BOM that does not validate — from an older project file, or one written by hand.
// The SU workspace checks a plan with scalableUnitLayout before it enables its actions, but saveScalableUnit checks one thing
// more (the BOM) and runs inside the store's update(), which has no handler for an exception. So "Save SU definition" and
// "Save SU and place" were enabled, and clicking either threw su-vendor-bom out of the click handler: nothing was saved, the
// workspace said nothing, and the same happened again on every click.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { createGpuExampleProject, DGX_B300_PUBLIC_ONE_SU, scalableUnitDraft, type VendorSuBom } from '@aidc/core';
import { ScalableUnitWorkspace } from '../src/panels/ScalableUnitWorkspace.tsx';
import { useApp } from '../src/store/appStore.ts';

const initial = useApp.getState();
/** a BOM with the shape of a file, not of the type: an item without a valid scope */
const brokenBom = (): VendorSuBom => structuredClone({ ...DGX_B300_PUBLIC_ONE_SU, items: [{ sku: 'X', name: 'No scope', quantity: 1, scope: 'per-rack' }] }) as unknown as VendorSuBom;

beforeEach(() => {
  const project = createGpuExampleProject('mi355x', 2048);
  const hallId = project.halls[0].id;
  project.scalableUnits = [{ ...scalableUnitDraft(project, hallId), vendorBom: brokenBom() }];
  useApp.setState({ ...initial, bootStatus: 'ready', uiLocale: 'en', serverOnline: false, atHome: false, page: 'architecture', project, hallId });
});
afterEach(() => { cleanup(); useApp.setState(initial); });

const button = (scope: ParentNode, selector: string) => scope.querySelector(selector) as HTMLButtonElement;
const text = (scope: ParentNode, selector: string) => scope.querySelector(selector)?.textContent ?? '';
/** Click an element and return every error that escaped its handler. */
const click = (element: Element): unknown[] => {
  const escaped: unknown[] = [];
  const onWindowError = (event: ErrorEvent) => { escaped.push(event.error ?? event.message); event.preventDefault(); };
  window.addEventListener('error', onWindowError);
  try { fireEvent.click(element); } catch (error) { escaped.push(error); } finally { window.removeEventListener('error', onWindowError); }
  return escaped;
};

it('while the attached BOM is invalid the workspace says so and disables both actions, and nothing escapes a click', () => {
  const view = render(<ScalableUnitWorkspace />);
  const message = text(view.container, '[data-su-workspace] > [role=alert]');
  expect(message).toMatch(/vendor BOM is invalid/i);
  expect(message).not.toContain('workflow.su'); // the message, not its key
  const save = button(view.container, '[data-su-save]'), place = button(view.container, '[data-su-layout]');
  expect(save.disabled).toBe(true);
  expect(place.disabled).toBe(true);
  expect(click(save)).toEqual([]);
  expect(click(place)).toEqual([]);
  // nothing was saved
  expect(useApp.getState().project.scalableUnits![0].vendorBom).toEqual(brokenBom());
  expect(text(view.container, '[role=status]')).not.toContain('SU definition saved');
});

it('once the attachment is removed the definition saves again, without an error', () => {
  const view = render(<ScalableUnitWorkspace />);
  fireEvent.click(button(view.container, '[data-su-vendor-bom] button:last-child')); // "Remove BOM attachment"
  expect(view.container.querySelector('[role=alert]')).toBeNull();
  const save = button(view.container, '[data-su-save]');
  expect(save.disabled).toBe(false);
  expect(click(save)).toEqual([]);
  expect(useApp.getState().project.scalableUnits![0].vendorBom).toBeUndefined();
  expect(text(view.container, '[role=status]')).toContain('SU definition saved');
});
