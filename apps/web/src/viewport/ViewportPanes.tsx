import { useCableFocus } from '../app/cablingNav.ts';
// r4 stream C (spec §3.2, S2): viewport panes — 3D · Plan · Section · Elevation, and Split (3D + 2D with a Splitter). Available on
// every page. Mode keys Digit1–5 are scoped to the viewport (a focused / hovered pane, data-keyscope view3d | view2d).
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useApp } from '../store/appStore.ts';
import { Viewer3D } from '../viewer/index.ts';
import { usePowerScenarioResult } from '../panels/PowerPanel.tsx';
import { t as tNow } from '../i18n/index.ts';
import { Splitter } from '../ui/Splitter.tsx';
import { View2DPane } from '../view2d/View2DPane.tsx';
import { equipmentMovePositions } from '../view2d/moveEquipment.ts';
import { hoverViewportKeyAction, viewportKeyAction, type ViewportKeyAction } from '../view2d/keyscope.ts';
import { selectViewportMode } from './selectMode.ts';
import { useReadOnly } from '../ui/Collab.tsx';
import { findCatalogItem, rowGroupsFromEquipment, type Project, type ProjectAnalysis } from '@aidc/core';
import type { ThermalResult } from '@aidc/thermal';
import {useNativeView} from '../app/nativeView.ts';

type ViewerProps = ComponentProps<typeof Viewer3D>;

class ViewerBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: Error) {
    return { error: e.message };
  }
  render() {
    if (this.state.error)
      return (
        <div className="empty" style={{ margin: 40 }}>
          {tNow('shell.viewport.error')}<br />
          <span className="mono">{this.state.error}</span><br />
          <button className="btn sm" style={{ marginTop: 10 }} onClick={() => this.setState({ error: null })}>{tNow('shell.viewport.retry')}</button>
        </div>
      );
    return this.props.children;
  }
}

export interface ViewportPanesProps {
  blankingOverride?:boolean;
  experiment?: { project: Project; result: ThermalResult; analysis?: ProjectAnalysis };
  field: ViewerProps['field'];
  fieldAnchor: ViewerProps['fieldAnchor'];
  rackValues?: ViewerProps['rackValues'];
  rackValueRange?: ViewerProps['rackValueRange'];
}

function View3DPane({ field, fieldAnchor, rackValues, rackValueRange, experiment,blankingOverride }: ViewportPanesProps) {
  const s = useApp(useShallow((st) => ({
    project: st.project,
    hallId: st.hallId,
    overlays: st.overlays,
    colorMode: st.colorMode,
    selection: st.selection,
    editMode: st.editMode,
    cameraPreset: st.cameraPreset,
    cameraNonce: st.cameraNonce,
    cameraMode: st.cameraMode,
    analysis: st.analysis,
    previewProject: st.previewProject,
    previewAnalysis: st.previewAnalysis,
    viewerApi: st.viewerApi,
    analysisFocus: st.analysisFocus,
    thermalOptions: st.thermal.options,
    powerHighlight: st.powerHighlight,
    setViewerApi: st.setViewerApi,
  })));
  const nativeActive=useNativeView(st=>!!st.session&&['starting','ready','closing'].includes(st.session.phase));
  const readOnly = useReadOnly();
  const cableFocus = useCableFocus();
  const powerScenarioResult = usePowerScenarioResult(); // T3 power plane scenario → 3D overlay
  const { project, hallId, overlays, colorMode, selection, editMode, cameraPreset, cameraNonce, analysis:liveAnalysis, previewProject, previewAnalysis } = s;
  const analysis=previewProject?previewAnalysis:liveAnalysis;
  const ref = useRef<HTMLDivElement>(null);
  const { viewerApi, analysisFocus } = s;
  useEffect(() => {
    if (!viewerApi || !analysisFocus) return;
    const frame = requestAnimationFrame(() => {
      const state = useApp.getState();
      if (state.viewerApi !== viewerApi || state.analysisFocus !== analysisFocus) return;
      if ('equipmentId' in analysisFocus) viewerApi.focusEquipment(analysisFocus.equipmentId, analysisFocus.view);
      else viewerApi.flyTo(analysisFocus.pose);
      useApp.setState({ analysisFocus: null });
    });
    return () => cancelAnimationFrame(frame);
  }, [viewerApi, analysisFocus]);
  const focusFrame=useRef<number|null>(null);
  useEffect(()=>()=>{if(focusFrame.current!==null)cancelAnimationFrame(focusFrame.current);},[]);
  const selectResource=useCallback((id:string|null,additive:boolean)=>{
    if(focusFrame.current!==null){cancelAnimationFrame(focusFrame.current);focusFrame.current=null;}
    const before=useApp.getState();if(before.previewProject)return;useCableFocus.getState().focus(before.project.id,'');before.select(id,additive);
  },[]);
  const focusResource=useCallback((id:string)=>{
    const before=useApp.getState(),e=(before.previewProject??before.project).equipment.find(e=>e.id===id);
    if(before.previewProject||before.editMode||!e||!findCatalogItem(e.catalogId)?.category.endsWith('-rack'))return;
    selectResource(id,false);
    focusFrame.current=requestAnimationFrame(()=>{focusFrame.current=null;const current=useApp.getState();if(current.project.id===before.project.id&&current.hallId===before.hallId&&!current.editMode&&current.selection.length===1&&current.selection[0]===id)current.viewerApi?.focusEquipment(id,'front');});
  },[selectResource]);
  const effectiveOverlays = useMemo(
    () => (experiment?.result.options.overrides?.containment === 'none' ? { ...overlays, containment: false } : overlays),
    [experiment?.result.options.overrides?.containment, overlays],
  );
  const handleMoveEquipment = useCallback((moves: Parameters<NonNullable<ViewerProps['onMoveEquipment']>>[0]) => {
    const current = useApp.getState();
    if (readOnly || experiment || !current.editMode || current.previewProject || current.project !== project || current.hallId !== hallId) return;
    const positions = equipmentMovePositions(current.project, moves);
    if (!positions) { current.notify(tNow('workflow.layout.invalidMove'), 'error'); return; }
    current.update(draft => {
      for (const equipment of draft.equipment) {
        const position = positions.get(equipment.id);
        if (position) equipment.position = position;
      }
    });
  }, [readOnly, experiment, project, hallId]);

  return (
    <div
      ref={ref}
      className="v3d-pane"
      data-keyscope="view3d"
      tabIndex={-1}
      onPointerDown={() => ref.current?.focus({ preventScroll: true })}
      onPointerEnter={() => {
        const a = document.activeElement;
        if (!a || a === document.body || ref.current?.closest('.viewport')?.contains(a)) ref.current?.focus({ preventScroll: true });
      }}
    >
      <ViewerBoundary>
        <Viewer3D
          nativeActive={nativeActive}
          project={experiment?.project ?? previewProject ?? project}
          hallId={hallId}
          analysis={experiment ? experiment.analysis ?? null : analysis}
          field={previewProject?null:field}
          fieldAnchor={fieldAnchor}
          airReturnMode={(experiment?.result.options ?? s.thermalOptions).includePlenum !== false && (experiment?.result.options ?? s.thermalOptions).coolerReturn !== 'top' ? 'plenum' : 'top'}
          blankingOverride={experiment?experiment.result.options.overrides?.blanking:blankingOverride}
          overlays={effectiveOverlays}
          colorMode={colorMode}
          rackValues={previewProject?undefined:rackValues}
          rackValueRange={rackValueRange}
          focusedCableKey={cableFocus.projectId === project.id ? cableFocus.key : undefined}
          selection={selection}
          onSelect={selectResource}
          onFocusEquipment={focusResource}
          editMode={editMode && !readOnly && !previewProject && !experiment}
          onMoveEquipment={handleMoveEquipment}
          cameraPreset={cameraPreset}
          persistCamera={!previewProject}
          cameraNonce={cameraNonce}
          cameraMode={previewProject ? 'orbit' : s.cameraMode}
          onReady={s.setViewerApi}
          powerScenario={previewProject?undefined:powerScenarioResult}
          powerHighlightIds={s.powerHighlight}
        />
      </ViewerBoundary>
    </div>
  );
}

export function ViewportPanes({ analysis = false, children, ...props }: ViewportPanesProps & { analysis?: boolean; children?: ReactNode }) {
  const v = useApp((s) => s.view2d);
  const rootRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 800 });

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = el;
      setSize((previous) => previous.w === w && previous.h === h ? previous : { w, h });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Digit1–5 (viewport scope): 3D · Plan · Section · Elevation · Split — in a focused pane, or in the hovered viewport while focus
  // sits outside every key scope (QA r4 view2d: after clicking a panel button, hovering the viewport and pressing 2 did nothing)
  const hovered = useRef(false);
  useEffect(() => {
    const el = rootRef.current;
    const apply = (a: ViewportKeyAction, e: KeyboardEvent) => {
      const st = useApp.getState();
      const view = st.view2d;
      if (a.kind === 'split') view.toggleSplit();
      else selectViewportMode(a.mode);
      e.preventDefault();
      e.stopPropagation();
    };
    const onKey = (e: KeyboardEvent) => {
      const a = viewportKeyAction(e);
      if (a) apply(a, e);
    };
    const onWindowKey = (e: KeyboardEvent) => {
      if (!hovered.current) return;
      const a = hoverViewportKeyAction(e);
      if (a) apply(a, e);
    };
    el?.addEventListener('keydown', onKey);
    window.addEventListener('keydown', onWindowKey);
    return () => {
      el?.removeEventListener('keydown', onKey);
      window.removeEventListener('keydown', onWindowKey);
    };
  }, []);

  const split = analysis && v.split;
  const vertical = v.splitAxis === 'v' || (v.splitAxis === 'auto' && size.w < size.h * 1.2);
  const total = vertical ? size.h : size.w;
  const planSize = Math.round(total * (1 - v.splitRatio));

  return (
    <div ref={rootRef} className="viewport-panes" onPointerEnter={() => { hovered.current = true; }} onPointerLeave={() => { hovered.current = false; }} data-mode={analysis && !split ? '3d' : v.mode} data-split={split ? (vertical ? 'v' : 'h') : undefined} style={{ flexDirection: vertical ? 'column' : 'row' }}>
      {(!analysis || split) && (
        <div className="viewport-pane" style={split ? { flex: `0 0 ${planSize}px` } : { flex: 1 }}>
          <View2DPane showToolbar={split} />
        </div>
      )}
      {split && (
        <Splitter
          orientation={vertical ? 'horizontal' : 'vertical'}
          value={planSize}
          min={total * 0.2}
          max={total * 0.8}
          defaultValue={total * 0.5}
          onChange={(px) => v.set({ splitRatio: Math.min(0.8, Math.max(0.2, 1 - px / Math.max(1, total))) })}
          ariaLabel={tNow('view2d.splitter')}
          className="viewport-splitter"
        />
      )}
      {analysis && (
        <div className="viewport-pane" style={{ flex: 1 }}>
          <View3DPane {...props} />
          {children}
        </div>
      )}
    </div>
  );
}
