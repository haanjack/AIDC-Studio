import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { create } from 'zustand';
import { hallRemovalSummary, makeHall } from '@aidc/core';
import { useApp } from '../store/appStore.ts';
import { useT } from '../i18n/index.ts';
import { Icon } from './icons.tsx';
import { useReadOnly } from './Collab.tsx';
import { useModal } from './useModal.ts';
import { fmtNum } from '../app/format.ts';

// Data hall lifecycle UI: workspace tabs, the shared manage menu and hall dialogs.

type HallDialog = { kind: 'add' } | { kind: 'rename'; hallId: string } | { kind: 'delete'; hallId: string };

export const useHallDialog = create<{ dialog: HallDialog | null; open: (d: HallDialog) => void; close: () => void }>((set) => ({
  dialog: null,
  open: (dialog) => set({ dialog }),
  close: () => set({ dialog: null }),
}));

/** Menu for one hall: rename · duplicate (empty / with layout) · delete. */
export function HallMenu({ hallId }: { hallId: string }) {
  const t = useT();
  const readOnly = useReadOnly();
  const halls = useApp((s) => s.project.halls);
  const duplicateHall = useApp((s) => s.duplicateHall);
  const notify = useApp((s) => s.notify);
  const openDialog = useHallDialog((s) => s.open);
  const [open, setOpen] = useState(false);
  // fixed position from the toggle's rect: the topbar and table cells clip overflow, so an absolutely positioned popover would be hidden
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    (ref.current?.querySelector<HTMLElement>('[role="menuitem"]'))?.focus();
    const outside = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); setOpen(false); (ref.current?.querySelector('[data-hall-menu-toggle]') as HTMLElement | null)?.focus(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];
      if (!items.length) return;
      const i = items.indexOf(document.activeElement as HTMLElement);
      (e.key === 'ArrowDown' ? items[(i + 1) % items.length] : items[(i - 1 + items.length) % items.length])?.focus();
    };
    const onResize = () => setOpen(false);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);
  const hall = halls.find((h) => h.id === hallId);
  if (!hall) return null;
  const run = (fn: () => void) => (e: ReactMouseEvent) => {
    e.stopPropagation();
    setOpen(false);
    fn();
  };
  const dup = (withLayout: boolean) => {
    const id = duplicateHall(hallId, withLayout);
    if (id) notify(t('halls.toast.duplicated', { name: useApp.getState().project.halls.find((h) => h.id === id)?.name ?? id }), 'ok');
  };
  return (
    <div className="hall-menu" ref={ref} data-hall-menu={hallId} onClick={(e) => e.stopPropagation()}>
      <button className="btn ghost sm" title={t('halls.manage')} aria-label={t('halls.manage')} aria-haspopup="menu" aria-expanded={open} data-ro-allow data-hall-menu-toggle onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setPos({ top: r.bottom + 4, right: Math.max(8, window.innerWidth - r.right) });
        setOpen(!open);
      }}>
        {t('halls.manageLabel')}<Icon name="chevron" size={14} strokeWidth={2} className="menu-chevron" />
      </button>
      {open && (
        <div className="hall-menu-pop" role="menu" style={pos ? { position: 'fixed', top: pos.top, right: pos.right } : undefined}>
          <div className="hall-menu-head">{hall.name}</div>
          <button role="menuitem" data-hall-action="rename" disabled={readOnly} onClick={run(() => openDialog({ kind: 'rename', hallId }))}>{t('halls.menu.rename')}</button>
          <button role="menuitem" data-hall-action="duplicate-empty" disabled={readOnly} onClick={run(() => dup(false))}>{t('halls.menu.duplicateEmpty')}</button>
          <button role="menuitem" data-hall-action="duplicate-layout" disabled={readOnly} onClick={run(() => dup(true))}>{t('halls.menu.duplicateLayout')}</button>
          <hr />
          <button role="menuitem" className="danger" data-hall-action="delete" disabled={readOnly || halls.length <= 1} title={halls.length <= 1 ? t('halls.menu.lastHall') : undefined} onClick={run(() => openDialog({ kind: 'delete', hallId }))}>
            {t('halls.menu.delete')}
          </button>
        </div>
      )}
    </div>
  );
}

/** Hall workspace tabs. Navigation never changes the active task or edits a hall. */
export function HallTabs() {
  const t = useT();
  const readOnly = useReadOnly();
  const halls = useApp((s) => s.project.halls);
  const hallId = useApp((s) => s.hallId);
  const setHall = useApp((s) => s.setHall);
  const openDialog = useHallDialog((s) => s.open);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const reveal = () => list.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    reveal();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(reveal);
    observer?.observe(list);
    return () => observer?.disconnect();
  }, [hallId]);
  return (
    <div className="hall-tabs-bar" data-hall-tabs-bar>
      <span className="hall-tabs-label">{t('halls.tabs.label')}</span>
      <div className="hall-tabs" role="tablist" aria-label={t('halls.tabs.aria')} ref={listRef} onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        const current = halls.findIndex((hall) => hall.id === hallId);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? halls.length - 1 : (current + (e.key === 'ArrowRight' ? 1 : -1) + halls.length) % halls.length;
        const hall = halls[next];
        if (hall) {
          setHall(hall.id);
          listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus({ preventScroll: true });
        }
      }}>
        {halls.map((hall, index) => <button key={hall.id} id={`hall-tab-${index}`} className="hall-tab" role="tab" data-hall-tab={hall.id}
          aria-selected={hall.id === hallId} aria-controls="hall-workspace-content" tabIndex={hall.id === hallId ? 0 : -1}
          title={hall.name} onClick={() => setHall(hall.id)}>{hall.name}</button>)}
      </div>
      <button className="btn ghost sm hall-tabs-add" data-hall-add title={t('halls.newTitle')} disabled={readOnly} onClick={() => openDialog({ kind: 'add' })}>
        <Icon name="plus" size={13} /><span className="lbl">{t('halls.new')}</span>
      </button>
      <HallMenu hallId={hallId} />
      <button className="btn sm hall-analysis-button" data-open-analysis aria-haspopup="dialog" onClick={() => useApp.getState().openAnalysis3D()}>
        <Icon name="cube" size={14} />{t('shell.analysis.open')}
      </button>
    </div>
  );
}

export function HallDialogs() {
  const dialog = useHallDialog((s) => s.dialog);
  const close = useHallDialog((s) => s.close);
  if (!dialog) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      {dialog.kind === 'add' && <AddHallDialog onClose={close} />}
      {dialog.kind === 'rename' && <RenameHallDialog hallId={dialog.hallId} onClose={close} />}
      {dialog.kind === 'delete' && <DeleteHallDialog hallId={dialog.hallId} onClose={close} />}
    </div>
  );
}

function DialogButtons({ onClose, label, disabled, danger }: { onClose: () => void; label: string; disabled?: boolean; danger?: boolean }) {
  const t = useT();
  return (
    <div className="row" style={{ gap: 6 }}>
      <span className="grow" />
      <button type="button" className="btn sm" onClick={onClose}>{t('halls.cancel')}</button>
      <button type="submit" className={`btn sm ${danger ? 'danger' : 'primary'}`} data-hall-confirm disabled={disabled}>{label}</button>
    </div>
  );
}

/** another hall already uses this name (trimmed, case-insensitive) — two identical entries in the hall select / IP map are ambiguous */
function nameTaken(halls: { id: string; name: string }[], name: string, selfId?: string): boolean {
  const n = name.trim().toLowerCase();
  return !!n && halls.some((h) => h.id !== selfId && h.name.trim().toLowerCase() === n);
}

function NameTakenHint({ show, id }: { show: boolean; id?: string }) {
  const t = useT();
  return show ? <span id={id} className="hint" role="alert" data-hall-name-taken style={{ margin: 0, color: 'var(--error-text)' }}>{t('halls.field.nameTaken')}</span> : null;
}

/** Quick sizes for a new hall (m): typical white-space footprints, from a single-pod extension to a full training hall. */
const HALL_SIZE_PRESETS = [
  { w: 24, d: 16 },
  { w: 48, d: 24 },
  { w: 64, d: 32 },
] as const;

function AddHallDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const ref = useRef<HTMLFormElement>(null);
  useModal(ref, onClose);
  const readOnly = useReadOnly();
  const project = useApp((s) => s.project);
  const addHall = useApp((s) => s.addHall);
  const notify = useApp((s) => s.notify);
  // a default hall name is generated in the UI language
  const locale = useApp((s) => s.uiLocale);
  const preview = useMemo(() => makeHall(project, { locale }), [project, locale]);
  const [name, setName] = useState(preview.name);
  const [w, setW] = useState(preview.width);
  const [d, setD] = useState(preview.depth);
  const [h, setH] = useState(preview.clearHeight);
  const taken = nameTaken(project.halls, name);
  const submit = () => {
    if (taken) return;
    const id = addHall({ name, width: w, depth: d, clearHeight: h });
    if (!id) return;
    notify(t('halls.toast.added', { name: name.trim() }), 'ok');
    onClose();
  };
  const area = w > 0 && d > 0 ? Math.round(w * d) : 0;
  return (
    <form ref={ref} className="modal" role="dialog" aria-modal="true" aria-label={t('halls.add.title')} data-hall-dialog="add" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <h2>{t('halls.add.title')}</h2>
      <div className="field"><label htmlFor="hall-add-name">{t('halls.field.name')}</label><input id="hall-add-name" type="text" autoFocus value={name} aria-invalid={taken || undefined} onChange={(e) => setName(e.target.value)} /><NameTakenHint show={taken} /></div>
      <div className="field">
        <label>{t('halls.add.preset')}</label>
        <div className="row" style={{ gap: 6 }}>
          {HALL_SIZE_PRESETS.map((p) => (
            <button key={`${p.w}x${p.d}`} type="button" className={`btn sm ${w === p.w && d === p.d ? 'primary' : ''}`} data-hall-preset={`${p.w}x${p.d}`} onClick={() => { setW(p.w); setD(p.d); }}>
              {p.w}×{p.d} m
            </button>
          ))}
        </div>
      </div>
      <div className="field"><label htmlFor="hall-add-w">{t('halls.field.width')}</label><input id="hall-add-w" type="number" min={1} step="any" value={w} onChange={(e) => setW(Number(e.target.value))} /></div>
      <div className="field"><label htmlFor="hall-add-d">{t('halls.field.depth')}</label><input id="hall-add-d" type="number" min={1} step="any" value={d} onChange={(e) => setD(Number(e.target.value))} /></div>
      <div className="field"><label htmlFor="hall-add-h">{t('halls.field.clearHeight')}</label><input id="hall-add-h" type="number" min={1} step="any" value={h} onChange={(e) => setH(Number(e.target.value))} /></div>
      <p className="hint" style={{ margin: 0 }}>
        {area > 0 ? t('halls.add.area', { a: fmtNum(area) }) : ''} · {t('halls.add.hint', { h, tile: preview.tileSize, x: preview.origin.x.toFixed(1), y: preview.origin.y.toFixed(1) })}
      </p>
      <DialogButtons onClose={onClose} label={t('halls.add.confirm')} disabled={readOnly || !name.trim() || taken || !(w > 0) || !(d > 0) || !(h > 0)} />
    </form>
  );
}

function RenameHallDialog({ hallId, onClose }: { hallId: string; onClose: () => void }) {
  const t = useT();
  const ref = useRef<HTMLFormElement>(null);
  useModal(ref, onClose);
  const readOnly = useReadOnly();
  const halls = useApp((s) => s.project.halls);
  const hall = halls.find((h) => h.id === hallId);
  const renameHall = useApp((s) => s.renameHall);
  const notify = useApp((s) => s.notify);
  const [name, setName] = useState(hall?.name ?? '');
  useEffect(() => { if (!hall) onClose(); }, [hall, onClose]);
  if (!hall) return null;
  const taken = nameTaken(halls, name, hallId);
  return (
    <form ref={ref} className="modal" role="dialog" aria-modal="true" aria-label={t('halls.rename.title')} data-hall-dialog="rename" onSubmit={(e) => {
      e.preventDefault();
      if (readOnly || taken || !name.trim()) return;
      if (name.trim() === hall.name) return onClose();
      if (renameHall(hallId, name)) { notify(t('halls.toast.renamed', { name: name.trim() }), 'ok'); onClose(); }
    }}>
      <h2>{t('halls.rename.title')}</h2>
      <div className="field"><label htmlFor="hall-rename">{t('halls.field.name')}</label><input id="hall-rename" type="text" data-autofocus value={name} aria-invalid={taken || undefined} aria-describedby={taken ? 'hall-rename-error' : undefined} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} /><NameTakenHint id="hall-rename-error" show={taken} /></div>
      <DialogButtons onClose={onClose} label={t('halls.rename.confirm')} disabled={readOnly || !name.trim() || taken} />
    </form>
  );
}

function DeleteHallDialog({ hallId, onClose }: { hallId: string; onClose: () => void }) {
  const t = useT();
  const ref = useRef<HTMLFormElement>(null);
  useModal(ref, onClose);
  const readOnly = useReadOnly();
  const project = useApp((s) => s.project);
  const thermal = useApp((s) => s.thermal);
  const removeHall = useApp((s) => s.removeHall);
  const notify = useApp((s) => s.notify);
  const sum = useMemo(() => hallRemovalSummary(project, hallId), [project, hallId]);
  const thermalN = thermal.scenarios.filter((sc) => sc.options.hallId === hallId).length + (thermal.result?.options.hallId === hallId ? 1 : 0);
  const rows: [string, number, Record<string, number>?][] = [
    ['equipment', sum.equipment], ['containments', sum.containments], ['trays', sum.trays], ['busways', sum.busways], ['reservations', sum.reservations],
    ['servicesZones', sum.servicesZones], ['clusters', sum.clusters, { m: sum.clustersRemoved }], ['wavePods', sum.wavePods, { m: sum.wavesRemoved }], ['thermal', thermalN + sum.thermalSnapshots],
  ];
  return (
    <form ref={ref} className="modal" role="alertdialog" aria-modal="true" aria-label={t('halls.delete.title', { name: sum.hallName })} data-hall-dialog="delete" style={{ width: 440 }} onSubmit={(e) => {
      e.preventDefault();
      const name = sum.hallName;
      if (removeHall(hallId)) {
        notify(t('halls.toast.removed', { name }), 'ok');
        onClose();
      }
    }}>
      <h2>{t('halls.delete.title', { name: sum.hallName })}</h2>
      <div className="secondary" style={{ fontSize: 12.5 }}>{t('halls.delete.intro')}</div>
      <ul className="hall-remove-list">
        {rows.map(([k, n, extra]) => <li key={k} className={n ? '' : 'zero'}>{t(`halls.delete.${k}`, { n, ...(extra ?? {}) })}</li>)}
      </ul>
      {!sum.allowed && <p className="hint" style={{ margin: 0 }}>{t('halls.menu.lastHall')}</p>}
      <p className="hint" style={{ margin: 0 }}>{t('halls.delete.undo')}</p>
      <DialogButtons onClose={onClose} label={t('halls.delete.confirm')} disabled={readOnly || !sum.allowed} danger />
    </form>
  );
}
