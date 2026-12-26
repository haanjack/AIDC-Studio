import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { inletValues, rackPowerValues } from '../app/derived.ts';
import { ResourceInspector } from '../inspector/ResourceInspector.tsx';
import { useApp } from '../store/appStore.ts';
import { useT } from '../i18n/index.ts';
import { downloadBlob } from '../view2d/runtime.ts';
import { Icon } from '../ui/icons.tsx';
import { cfdGradientCss, valueGradientCss } from '../viewer/colormap.ts';
import { ViewportPanes } from './ViewportPanes.tsx';
import { ViewportToolbar } from './ViewportToolbar.tsx';
import { useThermalExperiments } from '../app/thermalExperiments.ts';
import type { ExperimentKind } from '@aidc/thermal';
import { nativeSceneContext, useNativeView } from '../app/nativeView.ts';
import { NativeViewControls } from './NativeViewControls.tsx';
import { analyzeProject, resolveCatalog, withCatalog } from '@aidc/core';
import type { NativeFieldSource } from '../app/nativeField.ts';
import { openSimulation } from '../app/simulationNav.ts';
import { useSettings } from '../app/settings.ts';

export function AnalysisWindow() {
  const { project, hallId, colorMode, overlays, thermal, previewProject, viewerApi, closeAnalysis3D, libraryVersion, view2dSplit, toggleSplit, toast } = useApp(useShallow((s) => ({
    project: s.project,
    hallId: s.hallId,
    colorMode: s.colorMode,
    overlays: s.overlays,
    thermal: s.thermal,
    previewProject: s.previewProject,
    viewerApi: s.viewerApi,
    closeAnalysis3D: s.closeAnalysis3D,
    libraryVersion: s.libraryVersion,
    view2dSplit: s.view2d.split,
    toggleSplit: s.view2d.toggleSplit,
    toast: s.toast,
  })));
  const t = useT();
  const experiments = useThermalExperiments();
  const session = experiments.session;
  const selected = !previewProject && session && !session.stale ? session.cases.find(c => c.kind === experiments.activeKind && c.status === 'done' && c.inputs.options.hallId === hallId) : undefined;
  const result = selected?.result ?? thermal.result;
  const metrics = selected?.result?.metrics ?? thermal.metrics;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const exportMenu = useRef<HTMLDetailsElement>(null);
  const entry = useRef({ projectId: project.id, hallId });
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const nativePreparing = useNativeView(s => s.preparing);
  const numerical: NativeFieldSource | undefined = selected?.result ? { inputs: selected.inputs, result: selected.result, caseKind: selected.kind }
    : thermal.status === 'done' && thermal.completed?.result === thermal.result && thermal.result?.options.hallId === hallId ? { ...thermal.completed, caseKind: 'current' } : undefined;
  const nativeContext = useMemo(
    () => (advanced ? nativeSceneContext(selected?.inputs.project ?? project, hallId, selected?.sha256 ?? (numerical ? thermal.jobId ?? '' : ''), libraryVersion) : ''),
    [advanced, project, hallId, selected?.inputs.project, selected?.sha256, numerical, thermal.jobId, libraryVersion],
  );
  const experimentAnalysis = useMemo(() => selected ? withCatalog(resolveCatalog(selected.inputs.project, selected.inputs.library), () => analyzeProject(selected.inputs.project, undefined, { skipPlacement: true })) : undefined, [selected?.inputs]);
  const hall = project.halls.find((item) => item.id === hallId);
  const field = useMemo(() => result?.options.hallId === hallId ? { ...result, provenance: 'solver' as const } : null, [result, hallId]);
  const rack = useMemo(() => {
    if (colorMode === 'power') return rackPowerValues(project, hallId);
    if (colorMode === 'inlet-temp') return inletValues(metrics);
    return null;
  }, [colorMode, project, hallId, metrics]);
  const legend = previewProject ? null : rack ? {
    label: colorMode === 'power' ? 'shell.legend.rackPower' : 'shell.legend.rackInlet',
    range: rack.range,
    gradient: valueGradientCss(),
  } : field && overlays.thermal.mode !== 'off' ? {
    label: 'shell.legend.airTemp',
    range: overlays.thermal.rangeC,
    gradient: cfdGradientCss(),
  } : null;
  const filename = `${project.id}-${hallId}`;

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === workspaceRef.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  const toggleFullscreen = async () => {
    setFullscreenError(false);
    try {
      if (document.fullscreenElement === workspaceRef.current) await document.exitFullscreen();
      else await workspaceRef.current?.requestFullscreen();
    } catch {
      setFullscreenError(true);
    }
  };

  const returnToEditor = () => {
    const state = useApp.getState();
    if (state.project.id === entry.current.projectId && state.hallId !== entry.current.hallId) state.setHall(entry.current.hallId);
    closeAnalysis3D();
  };

  const escape = () => {
    if (exportMenu.current?.open) {
      exportMenu.current.open = false;
      exportMenu.current.querySelector('summary')?.focus();
    } else if (layersOpen) {
      setLayersOpen(false);
      workspaceRef.current?.querySelector<HTMLElement>('[data-layers-toggle]')?.focus();
    } else if (document.fullscreenElement === workspaceRef.current) void toggleFullscreen();
    else returnToEditor();
  };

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
      onCancel={(event) => { event.preventDefault(); escape(); }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented || document.pointerLockElement) return;
        event.preventDefault();
        escape();
      }}>
      <div ref={workspaceRef} className="analysis-workspace" data-analysis-workspace>
        <header className="analysis-header">
          <div className="analysis-title">
            <button className="btn sm" data-analysis-close onClick={returnToEditor} autoFocus>← {t('shell.analysis.back')}</button>
            <h2 id="analysis-window-title">{t('shell.analysis.open')}</h2>
            {project.halls.length < 2 || previewProject ? <span>{hall?.name}</span> : <select aria-label={t('shell.analysis.hall')} value={hallId} onChange={event => {
              useApp.getState().setHall(event.target.value);
              useApp.getState().view2d.set({ split: view2dSplit });
            }}>{project.halls.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}
            {previewProject && <span>{t('layout.review.ready')}</span>}
          </div>
          <div className="analysis-actions">
            {!previewProject && session && !session.stale && <select aria-label={t('experiments.case')} data-experiment-view value={selected?.kind ?? ''} onChange={event => experiments.select((event.target.value || null) as ExperimentKind | null)}>
              <option value="">{t('experiments.current')}</option>
              {session.cases.filter(c => c.status === 'done').map(c => <option key={c.kind} value={c.kind}>{t(`experiments.kind.${c.kind}`)}</option>)}
            </select>}
            <button className="btn sm" data-viewport-split aria-pressed={view2dSplit} onClick={() => toggleSplit()}>⧉ {t('shell.analysis.split')}</button>
            {document.fullscreenEnabled && <button className="btn sm" data-analysis-fullscreen aria-pressed={fullscreen} onClick={() => void toggleFullscreen()}>{t(fullscreen ? 'shell.analysis.exitFullscreen' : 'shell.analysis.fullscreen')}</button>}
            <details ref={exportMenu} className="analysis-menu">
              <summary className="btn sm" aria-label={t('shell.analysis.more')} title={t('shell.analysis.more')}>⋯</summary>
              <div className="analysis-menu-content action-menu">
                <button className="btn sm" data-graphics-open onClick={() => {if(exportMenu.current)exportMenu.current.open=false;useSettings.getState().show('graphics');}}><Icon name="settings" size={13} />{t('settings.graphics')}</button>
                {!previewProject&&<>
                <button className="btn sm" data-analysis-png disabled={!viewerApi} onClick={exportImage}><Icon name="camera" size={14} />{t('docs.export.screenshot')}</button>
                <button className="btn sm" data-analysis-glb disabled={!viewerApi || exporting || nativePreparing} onClick={() => void exportModel()}><Icon name="cube" size={14} />{exporting ? t('docs.all.building') : t('docs.export.glb')}</button>
                <details className="analysis-advanced" onToggle={e=>setAdvanced(e.currentTarget.open)}><summary>{t('shell.view.advanced')}</summary>{advanced && <NativeViewControls viewer={viewerApi} context={nativeContext} exporting={exporting} field={numerical?.result.blockedFaces ? numerical : undefined} containment={selected?.inputs.options.overrides?.containment} blanking={result?.options.overrides?.blanking} />}</details>
                </>}
              </div>
            </details>
          </div>
        </header>
        {selected && <div data-experiment-banner={selected.kind} className="caption" style={{ padding: '6px 14px' }}>{t(`experiments.kind.${selected.kind}`)} · {t(selected.result?.metrics.converged ? 'experiments.converged' : 'experiments.unconverged')} · {selected.inputs.options.cellSize} m · SHA256 {selected.sha256.slice(0, 12)}</div>}
        {exportError && <div className="analysis-export-error" role="alert">{exportError}</div>}
        {fullscreenError && <div className="analysis-export-error" role="alert">{t('shell.analysis.fullscreenError')}</div>}
        <div className="viewport analysis-body">
          <ViewportPanes analysis experiment={selected?.result ? { project: selected.inputs.project, result: selected.result, analysis: experimentAnalysis } : undefined} field={field} fieldAnchor={undefined} rackValues={rack?.values} rackValueRange={rack?.range} blankingOverride={result?.options.overrides?.blanking}>
            <ViewportToolbar analysis layersOpen={layersOpen} onLayersToggle={() => setLayersOpen(!layersOpen)} thermalAvailable={!!field&&!previewProject} airflowAvailable={!!field?.velocity.length&&!previewProject} onOpenThermal={previewProject?undefined:()=>{closeAnalysis3D();openSimulation('cfd');}} />
            {legend && (
              <div className="viewport-legend glass" style={{ padding: '8px 10px', width: 240 }}>
                <div className="secondary" style={{ fontSize: 11.5, marginBottom: 4 }}>{t(legend.label)}</div>
                <div style={{ height: 8, borderRadius: 4, background: legend.gradient }} />
                <div className="row" style={{ justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                  {legend.range.map((value, index) => <span key={index}>{value.toFixed(1)}</span>)}
                </div>
              </div>
            )}
          </ViewportPanes>
          {!previewProject && <ResourceInspector />}
        </div>
        {toast && <div className={`toast ${toast.kind}`} role="status">
          <Icon name={toast.kind === 'error' ? 'error' : toast.kind === 'ok' ? 'check' : 'info'} />
          {toast.text}
        </div>}
      </div>
    </dialog>
  );
}
