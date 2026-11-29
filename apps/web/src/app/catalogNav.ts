import { create } from 'zustand';
import { useApp } from '../store/appStore.ts';

type CatalogRequest = { kind: 'item'; id: string } | { kind: 'search' };

export const useCatalogNav = create<{ request: CatalogRequest | null }>(() => ({ request: null }));

export function openCatalogItem(id: string) {
  useCatalogNav.setState({ request: { kind: 'item', id } });
  useApp.getState().setPage('catalog');
}

export function openCatalogSearch() {
  useCatalogNav.setState({ request: { kind: 'search' } });
  useApp.getState().setPage('catalog');
}
