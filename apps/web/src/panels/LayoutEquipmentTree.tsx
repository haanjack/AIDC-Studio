import { useMemo } from 'react';
import { findCatalogItem, scalableUnitMembership, type EquipmentInstance } from '@aidc/core';
import { useApp } from '../store/appStore.ts';
import { useI18n } from '../i18n/index.ts';

export function LayoutEquipmentTree() {
  const project = useApp((s) => s.project);
  const hallId = useApp((s) => s.hallId);
  const selection = useApp((s) => s.selection);
  const select = useApp((s) => s.select);
  const setPanelWide = useApp((s) => s.setPanelWide);
  const setEditMode = useApp((s) => s.setEditMode);
  const view2d = useApp((s) => s.view2d);
  const { t } = useI18n();
  const hall = project.halls.find((h) => h.id === hallId);
  const unassignedLabel = t('workflow.layout.unassigned');
  const groups = useMemo(() => {
    const map = new Map<string, EquipmentInstance[]>();
    const names = new Map(project.scalableUnits?.map((plan) => [plan.id, plan.name]));
    for (const e of project.equipment) {
      if (e.hallId !== hallId) continue;
      const unit = scalableUnitMembership(e);
      const key = unit ? `${names.get(unit.definition) ?? unit.definition} · ${unit.instance}` : e.rowId ?? unassignedLabel;
      let list = map.get(key);
      if (!list) { list = []; map.set(key, list); }
      list.push(e);
    }
    return [...map];
  }, [project.equipment, project.scalableUnits, hallId, unassignedLabel]);
  const selectedSet = useMemo(() => new Set(selection), [selection]);
  return <section data-equipment-tree><h3>{t('workflow.layout.structure')} · {hall?.name}</h3><p className="hint">{t('workflow.layout.manualHint')}</p>{groups.map(([group, items]) => <details key={group} className="layout-equipment-group"><summary>{group} · {items.length}</summary><ul>{items.map((e) => <li key={e.id}><button className={`btn ghost sm ${selectedSet.has(e.id) ? 'active' : ''}`} data-ro-allow onClick={() => { select(e.id); setPanelWide(false); view2d.open({ mode: 'plan', hallId }); }}>{e.tag} · {findCatalogItem(e.catalogId)?.name ?? e.catalogId}</button><span className="hint">{e.position.x.toFixed(1)}, {e.position.y.toFixed(1)} m</span></li>)}</ul></details>)}<button className="btn" disabled={!selection.length} onClick={() => { setPanelWide(false); view2d.open({ mode: 'plan', hallId }); setEditMode(true); }}>{t('workflow.layout.manual')}</button></section>;
}
