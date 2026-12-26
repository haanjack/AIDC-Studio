import { create } from 'zustand';

export type SettingsTab = 'general' | 'graphics' | 'colors' | 'project' | 'keyboard' | 'ai' | 'mcp' | 'about';
export const useSettings = create<{
  open: boolean;
  tab: SettingsTab;
  show(tab?: SettingsTab): void;
  close(): void;
}>((set) => ({
  open: false,
  tab: 'general',
  // Opening app preferences must not resume a project-specific editor.
  show: (tab) => set((s) => ({ open: true, tab: tab ?? (s.tab === 'project' || s.tab === 'colors' ? 'general' : s.tab) })),
  close: () => set({ open: false }),
}));
