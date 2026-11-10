import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { findCatalogItem } from '@aidc/core';
import { equipmentKW, inletValues, rackPowerValues } from '../app/derived.ts';
import { fmtPower } from '../app/format.ts';
import { useApp } from '../store/appStore.ts';
import { useT } from '../i18n/index.ts';
import { downloadBlob } from '../view2d/runtime.ts';
import { Icon } from '../ui/icons.tsx';
import { ViewportPanes } from './ViewportPanes.tsx';
import { ViewportToolbar } from './ViewportToolbar.tsx';

export function AnalysisWindow() {
  const { project, hallId, colorMode, thermal, selection, viewerApi, closeAnalysis3D, select, setPage } = useApp();
  const t = useT();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const hall = project.halls.find((item) => item.id === hallId);
  const field = thermal.result?.options.hallId === hallId ? thermal.result : null;
  const rack = useMemo(() => {
    if (colorMode === 'power') return rackPowerValues(project, hallId);
    if (colorMode === 'inlet-temp') return inletValues(thermal.metrics);
    return null;
  }, [colorMode, project, hallId, thermal.metrics]);
  const equipment = selection.length === 1 ? project.equipment.find((item) => item.id === selection[0] && item.hallId === hallId) : undefined;
  const item = equipment ? findCatalogItem(equipment.catalogId) : undefined;
  const temperature = equipment ? thermal.metrics?.racks.find((row) => row.id === equipment.id) : undefined;
  const filename = `${project.id}-${hallId}`;

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener = document.activeElement;
    const { project: { id: projectId }, hallId: openedHallId, view2d: previousView } = useApp.getState();
    dialog.showModal();
    return () => {
      dialog.close();
      const current = useApp.getState();
      if (current.project.id === projectId && current.hallId === openedHallId) {
        const { mode, activeCutId, elevation, depth, tool } = previousView;
        const view = current.view2d;
        if (view.mode !== mode || view.activeCutId !== activeCutId || view.elevation !== elevation || view.depth !== depth || view.tool !== tool) {
          view.set({ mode, activeCutId, elevation, depth, tool });
        }
      }
      if (opener instanceof HTMLElement && opener.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
      else document.querySelector<HTMLElement>('[data-open-analysis]')?.focus({ preventScroll: true });
    };
  }, []);

  const exportModel = async () => {
    if (!viewerApi || exporting) return;
    setExportError('');
    setExporting(true);
    try {
      const buffer = await viewerApi.exportGlb();
      downloadBlob(new Blob([buffer], { type: 'model/gltf-binary' }), `${filename}.glb`);
    } catch (error) {
      setExportError(t('shell.analysis.exportFailed', { error: error instanceof Error ? error.message : String(error) }));
    } finally {
      setExporting(false);
    }
  };

  const exportImage = () => {
    if (!viewerApi) return;
    setExportError('');
    try {
      const link = document.createElement('a');
      link.href = viewerApi.screenshot();
      link.download = `${filename}.png`;
      link.click();
    } catch (error) {
      setExportError(t('shell.analysis.exportFailed', { error: error instanceof Error ? error.message : String(error) }));
    }
  };

  return (
    <dialog ref={dialogRef} className="analysis-window" data-analysis-window aria-labelledby="analysis-window-title"
      onCancel={(event) => { event.preventDefault(); closeAnalysis3D(); }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented || document.pointerLockElement) return;
        event.preventDefault();
        closeAnalysis3D();
      }}>
      <header className="analysis-header">
        <div className="analysis-title">
          <h2 id="analysis-window-title">{t('shell.analysis.open')}</h2>
          <span>{hall?.name}</span>
        </div>
        <div className="analysis-actions">
          <button className="btn sm" data-analysis-png disabled={!viewerApi} onClick={exportImage} title={t('docs.export.screenshot')}><Icon name="camera" size={14} />PNG</button>
          <button className="btn sm" data-analysis-glb disabled={!viewerApi || exporting} onClick={() => void exportModel()} title={t('docs.export.glb')}><Icon name="cube" size={14} />{exporting ? t('docs.all.building') : 'GLB'}</button>
          <button className="btn sm" data-analysis-close onClick={closeAnalysis3D} autoFocus>{t('shell.analysis.close')}</button>
        </div>
      </header>
      {exportError && <div className="analysis-export-error" role="alert">{exportError}</div>}
      <div className="viewport analysis-body">
        <ViewportPanes analysis field={field} fieldAnchor={undefined} rackValues={rack?.values} rackValueRange={rack?.range} />
        <ViewportToolbar analysis />
        {equipment && item && (
          <aside className="viewport-inspector glass analysis-inspector" data-analysis-selection>
            <div className="row"><strong className="mono grow">{equipment.tag}</strong><button className="btn ghost sm" aria-label={t('shell.analysis.clearSelection')} onClick={() => select(null)}>×</button></div>
            <div className="secondary">{item.name}</div>
            <div className="hint">{fmtPower(equipmentKW(equipment.catalogId, equipment.loadFactor ?? 1))} · ({equipment.position.x.toFixed(2)}, {equipment.position.y.toFixed(2)}) m · {equipment.rotationDeg}°</div>
            {temperature && <div className="hint">{t('shell.inspector.inlet', { inlet: temperature.inletMaxC.toFixed(1), exhaust: temperature.exhaustC.toFixed(1) })}</div>}
            <button className="btn sm" onClick={() => { closeAnalysis3D(); setPage('layout'); }}>{t('shell.inspector.editInLayout')}</button>
          </aside>
        )}
      </div>
    </dialog>
  );
}
