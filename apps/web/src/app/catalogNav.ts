import {create} from 'zustand';
import {useApp} from '../store/appStore.ts';
export const useCatalogNav=create<{itemId:string|null;choose:(itemId:string|null)=>void}>(set=>({itemId:null,choose:itemId=>set({itemId})}));
export function openCatalogItem(id:string){useCatalogNav.getState().choose(id);useApp.getState().setPage('catalog');}
