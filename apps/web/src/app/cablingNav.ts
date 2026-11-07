import { create } from 'zustand';
/** View state only: persisted expert edits belong to Project.network.cableEdits. */
export const useCableFocus = create<{ projectId: string; key: string;focus(projectId: string, key: string): void }>((set) => ({
  projectId: '', key: '',focus: (projectId, key) => set({projectId,key}),
}));
