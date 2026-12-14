import { useState } from 'react';
import { catalogItems, FACILITY_EQUIPMENT_CATEGORIES, type EquipmentCategory, type FacilityEquipmentRequest } from '@aidc/core';
import { useI18n } from '../i18n/index.ts';
import { NumberField } from '../ui/controls.tsx';
import { randomUuid } from '../app/session.ts';
import { Icon } from '../ui/icons.tsx';

const defaults: Partial<Record<EquipmentCategory, string>> = { ups: 'ups-generic-500', transformer: 'xfmr-3000', switchgear: 'switchgear-lv-4000a', generator: 'genset-2500', battery: 'bess-2mw', rpp: 'rpp-800a', cdu: 'cdu-row-l2l-700', crah: 'crah-generic-100', chiller: 'chiller-ac-1500', 'dry-cooler': 'drycooler-2000', 'cooling-tower': 'coolingtower-1500', 'network-rack': 'network-rack-48u' };
export function FacilityEquipmentToolbox({ roomId, disabled, armed, armedRotation, onArm, onAutomatic, onCancel, onDesign }: {
  roomId: string; disabled: boolean; armed: boolean; onArm: (request: FacilityEquipmentRequest) => void;
  armedRotation?: FacilityEquipmentRequest['rotation'];
  onAutomatic: (request: FacilityEquipmentRequest) => void; onCancel: () => void; onDesign: () => void;
}) {
  const { t, num } = useI18n();
  const [category, setCategory] = useState<EquipmentCategory>('ups'), [model, setModel] = useState(defaults.ups!), [quantity, setQuantity] = useState(1), [columns, setColumns] = useState(4), [gap, setGap] = useState(.6), [rotation, setRotation] = useState<FacilityEquipmentRequest['rotation']>(0);
  const all = catalogItems(), models = all.filter(c => c.category === category), item = models.find(c => c.id === model) ?? models[0];
  const request = (): FacilityEquipmentRequest => ({ catalogId: item?.id ?? '', quantity, columns, gap, rotation, spaceId: roomId, seed: randomUuid() });
  const edit = (action: () => void) => { if (armed) onCancel(); action(); };
  return <section className="spatial-toolbox equipment-toolbox" aria-label={t('facility.equipment.add')}>
    <div className="toolbox-heading"><h3>{t('facility.equipment.add')}</h3><button className="btn ghost sm" data-ro-allow onClick={onDesign}>{t('facility.equipment.designGroups')}</button></div>
    <p className="hint">{t('facility.equipment.paletteHint')}</p>
    <div className="spatial-palette equipment-palette">{FACILITY_EQUIPMENT_CATEGORIES.filter(c => all.some(item => item.category === c)).map(c => <button key={c} className={`spatial-tool ${category === c ? 'active' : ''}`} disabled={disabled} aria-pressed={category === c} onClick={() => edit(() => { setCategory(c); setModel(defaults[c] ?? ''); })}><FacilityTypeIcon category={c} /><span>{t(`catalog.cat.${c}`)}</span></button>)}</div>
    <fieldset disabled={disabled} className="equipment-tool-controls">
      <label className="equipment-model">{t('facility.equipment.model')}<select value={item?.id ?? ''} onChange={e => edit(() => setModel(e.target.value))}>{models.map(m => <option key={m.id} value={m.id}>{m.vendor} · {m.model || m.name}</option>)}</select></label>
      <NumberField label={t('facility.equipment.quantity')} min={1} max={50} step={1} value={quantity} onChange={v => edit(() => setQuantity(Math.max(1, Math.min(50, Math.round(v)))))} />
      <label>{t('monitor.rotation')}<select value={armed?armedRotation??rotation:rotation} onChange={e => edit(() => setRotation(Number(e.target.value) as typeof rotation))}>{[0, 90, 180, 270].map(n => <option key={n} value={n}>{n}°</option>)}</select></label>
      <details className="equipment-spacing"><summary>{t('facility.equipment.spacing')}</summary><div className="row"><NumberField label={t('facility.equipment.columns')} min={1} max={50} step={1} value={columns} onChange={v => edit(() => setColumns(Math.max(1, Math.min(50, Math.round(v)))))} /><NumberField label={t('facility.equipment.gap')} unit="m" min={0} max={10} step={.1} value={gap} onChange={v => edit(() => setGap(Math.max(0, Math.min(10, v))))} /></div></details>
      <div className="equipment-place-actions"><button className={`btn primary equipment-drag-handle ${armed ? 'active' : ''}`} disabled={!item} draggable={!disabled && !!item} onClick={() => onArm(request())} onDragStart={e => { const r = request(); e.dataTransfer.setData('application/x-aidc-equipment', JSON.stringify(r)); e.dataTransfer.effectAllowed = 'copy'; onArm(r); }} onDragEnd={onCancel}><Icon name="move" />{t('facility.equipment.place', { n: quantity })}</button><button className="btn" disabled={!item} onClick={() => onAutomatic(request())}>{t('facility.equipment.automatic')}</button>{armed && <button className="btn" onClick={onCancel}>{t('facility.cancel')}</button>}</div>
    </fieldset>
    {item && <p className="hint equipment-size">{`${t('monitor.width')} ${num(item.dims.w, 2)} × ${t('monitor.depth')} ${num(item.dims.d, 2)} × ${t('monitor.height')} ${num(item.dims.h, 2)} m`} · {t('facility.equipment.spatialOnly')}</p>}
  </section>;
}

const symbols: Partial<Record<EquipmentCategory, string>> = {
  ups: 'M5 3h14v18H5zM8 7h8M8 10h4M13 12l-4 5h3l-1 3 5-6h-3z',
  transformer: 'M3 5h18v14H3zM8 7c4 0 4 10 0 10M8 7c-4 0-4 10 0 10M16 7c4 0 4 10 0 10M16 7c-4 0-4 10 0 10M6 21v-2M18 21v-2',
  switchgear: 'M3 4h18v17H3zM9 4v17M15 4v17M6 8v2M12 8v2M18 8v2M6 14v3M12 14v3M18 14v3',
  generator: 'M3 7h18v12H3zM6 7V4h5v3M6 19v2M18 19v2M6 11h5v4H6zM15 10v6M18 10v6',
  battery: 'M4 6h16v15H4zM9 6V3h6v3M7 12h4M9 10v4M14 12h3',
  rpp: 'M6 3h12v18H6zM9 7h6M9 11h6M9 15h2M13 15h2M9 18h2M13 18h2',
  cdu: 'M5 4h14v17H5zM8 8h8M8 12h3v5h5M12 4V1M16 21v2M11 12l-2-2M11 12l-2 2',
  crah: 'M3 5h18v14H3zM7 21v-2M17 21v-2M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 8v8M8 12h8',
  chiller: 'M2 7h20v12H2zM6 7V4M18 7V4M6 19v2M18 19v2M8 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM17 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  'dry-cooler': 'M3 8h18v11H3zM6 19v3M18 19v3M7 8V3M12 8V1M17 8V3M6 12h12M6 15h12',
  'cooling-tower': 'M8 3h8l-1 7 5 11H4l5-11zM9 6h6M8 15h8M6 18h12',
  'network-rack': 'M5 2h14v20H5zM8 6h8M8 10h8M8 14h8M8 18h8M8 6v.1M8 10v.1',
};
export function FacilityTypeIcon({ category }: { category: EquipmentCategory }) { return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={symbols[category] ?? symbols.ups} /></svg>; }
