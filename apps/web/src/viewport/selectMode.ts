import { rowGroupsFromEquipment } from '@aidc/core';
import { useApp } from '../store/appStore.ts';
import { crossSectionThroughEquipment, longSectionThroughRow } from '../view2d/cutTool.ts';
import type { ViewMode } from '../view2d/store.ts';

export function selectViewportMode(mode: ViewMode) {
  const state = useApp.getState();
  const view = state.view2d;
  if (mode === 'section') {
    const project = state.previewProject ?? state.project;
    const rows = rowGroupsFromEquipment(state.hallId, project.equipment);
    const selected = project.equipment.find((item) => item.id === state.selection.at(-1) && item.hallId === state.hallId);
    const selectedCut = selected ? crossSectionThroughEquipment(selected, rows) : null;
    const hallCuts = view.cuts.filter((cut) => cut.hallId === state.hallId);
    if (!hallCuts.length) {
      const made = view.addCuts([...(selectedCut ? [selectedCut] : []), ...rows.map((row) => longSectionThroughRow(row))]);
      if (selectedCut && made[0]) view.set({ activeCutId: made[0].id });
    } else if (selected && selectedCut) {
      const cut = hallCuts.find((cut) => cut.kind === 'pod-transverse' && cut.anchorId === selected.id) ?? view.addCut(selectedCut);
      view.set({ activeCutId: cut.id });
    }
  }
  view.setMode(mode);
  if (state.analysis3dOpen && mode !== '3d' && !view.split) view.set({ split: true });
}
