// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { findCatalogItem } from '@aidc/core';
import { ComposerTab } from '../src/panels/CatalogPanel.tsx';
import { useApp } from '../src/store/appStore.ts';

const original = useApp.getState();
afterEach(() => {
  cleanup();
  useApp.setState(original, true);
});

it.each(['amd-helios-mi455x-2nic', 'nvidia-gb300-nvl72'])('rejects copying %s before showing any editable rack or blueprint', (id) => {
  useApp.setState({ uiLocale: 'en' });
  const seed = findCatalogItem(id)!;
  const supported = findCatalogItem('amd-mi355x-dlc-8x')!;
  const onSeedChange = vi.fn();
  const view = render(<ComposerTab items={[seed, supported]} target="project"
    onSave={vi.fn()} takenIds={new Set()} seed={seed} onSeedChange={onSeedChange} />);
  expect(view.getByRole('status').textContent).toContain('cannot be reconstructed');
  expect(view.queryByRole('spinbutton')).toBeNull();
  expect(view.queryByText('Rack blueprint')).toBeNull();
  expect(view.container.querySelector('[data-composer-save]')).toBeNull();
  fireEvent.change(view.getByRole('combobox', { name: 'Rack configuration to copy' }), { target: { value: supported.id } });
  expect(onSeedChange).toHaveBeenCalledWith(supported.id);
});
