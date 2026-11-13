import { create } from 'zustand';

export type SettingsTab = 'general' | 'graphics' | 'colors' | 'project' | 'keyboard' | 'ai' | 'about';
export const useSettings = create<{
  open: boolean;
  tab: SettingsTab;
  show(tab?: SettingsTab): void;
  close(): void;
}>((set) => ({
  open: false,
  tab: 'general',
  show: (tab) => set((s) => ({ open: true, tab: tab ?? s.tab })),
  close: () => set({ open: false }),
}));
