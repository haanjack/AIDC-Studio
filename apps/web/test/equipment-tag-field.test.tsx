// @vitest-environment happy-dom
// The equipment tag identifies a rack in its hall (deploy deliverables address rack ends as H<hall>.<tag>-U<u>). The layout
// editor's tag field must therefore refuse a blank tag and a tag another rack of the hall already carries.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { EquipmentTagField } from '../src/panels/EquipmentTagField.tsx';
import { useApp } from '../src/store/appStore.ts';
import type { EquipmentInstance, Project } from '@aidc/core';

const initial = useApp.getState();
let project: Project;
let rack: EquipmentInstance;
beforeEach(() => {
  useApp.setState({ ...initial, uiLocale: 'en' });
  project = structuredClone(initial.project);
  const hallId = project.halls[0].id;
  const source = project.equipment.find((e) => e.hallId === hallId)!;
  rack = { ...structuredClone(source), id: 'rack-a', tag: 'NET-A' };
  // a second rack of the hall, and one in another hall
  project.equipment = [rack, { ...structuredClone(source), id: 'rack-b', tag: 'NET-B' }, { ...structuredClone(source), id: 'rack-elsewhere', hallId: 'another-hall', tag: 'REMOTE-1' }];
});
afterEach(() => { cleanup(); useApp.setState(initial); vi.restoreAllMocks(); });

const field = () => document.querySelector('[data-equipment-tag]') as HTMLInputElement;
const error = () => document.querySelector('[data-equipment-tag-error]');

it('commits a trimmed tag that is free in the hall and then follows the saved tag', () => {
  const onCommit = vi.fn();
  const { rerender } = render(<EquipmentTagField project={project} equipment={rack} label="Tag" onCommit={onCommit} />);
  fireEvent.change(field(), { target: { value: '  NET-A2  ' } });
  expect(onCommit).not.toHaveBeenCalled();
  fireEvent.blur(field());
  expect(onCommit).toHaveBeenCalledExactlyOnceWith('NET-A2');
  expect(error()).toBeNull();
  rerender(<EquipmentTagField project={project} equipment={{ ...rack, tag: 'NET-A2' }} label="Tag" onCommit={onCommit} />);
  expect(field().value).toBe('NET-A2');
});

it('does not save a tag another rack of the hall carries, and says which one', () => {
  const onCommit = vi.fn();
  render(<EquipmentTagField project={project} equipment={rack} label="Tag" onCommit={onCommit} />);
  fireEvent.change(field(), { target: { value: 'NET-B' } });
  expect(field().getAttribute('aria-invalid')).toBe('true');
  expect(error()).toHaveProperty('dataset.equipmentTagError', 'taken');
  expect(error()!.textContent).toContain('"NET-B"');
  fireEvent.blur(field());
  fireEvent.keyDown(field(), { key: 'Enter' });
  expect(onCommit).not.toHaveBeenCalled();
  // Escape restores the saved tag and clears the error
  fireEvent.keyDown(field(), { key: 'Escape' });
  expect(field().value).toBe('NET-A');
  expect(error()).toBeNull();
});

it('does not save a blank tag', () => {
  const onCommit = vi.fn();
  render(<EquipmentTagField project={project} equipment={rack} label="Tag" onCommit={onCommit} />);
  fireEvent.change(field(), { target: { value: '   ' } });
  expect(error()).toHaveProperty('dataset.equipmentTagError', 'blank');
  fireEvent.blur(field());
  expect(onCommit).not.toHaveBeenCalled();
});

it('does not report the rack for its own current tag', () => {
  const onCommit = vi.fn();
  render(<EquipmentTagField project={project} equipment={rack} label="Tag" onCommit={onCommit} />);
  fireEvent.change(field(), { target: { value: 'NET-A' } });
  expect(field().getAttribute('aria-invalid')).toBeNull();
  expect(error()).toBeNull();
});

it('is scoped to the hall: a tag only a rack of another hall carries can be used, and an unchanged tag is not saved', () => {
  const onCommit = vi.fn();
  const { rerender } = render(<EquipmentTagField project={project} equipment={rack} label="Tag" onCommit={onCommit} />);
  fireEvent.change(field(), { target: { value: 'REMOTE-1' } });
  expect(error()).toBeNull();
  fireEvent.blur(field());
  expect(onCommit).toHaveBeenCalledExactlyOnceWith('REMOTE-1');
  // the caller saved it and re-renders the rack with its new tag: leaving the field then saves nothing
  rerender(<EquipmentTagField project={project} equipment={{ ...rack, tag: 'REMOTE-1' }} label="Tag" onCommit={onCommit} />);
  fireEvent.blur(field());
  expect(onCommit).toHaveBeenCalledTimes(1);
});
