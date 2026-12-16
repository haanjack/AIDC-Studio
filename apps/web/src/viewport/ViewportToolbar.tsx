// View controls for the 2D workspace and the explicitly opened 3D analysis window.
import { useShallow } from 'zustand/react/shallow';
import {LAYER_PRESETS,activeLayerPreset,type LayerPreset} from '../viewer/layerPresets.ts';
import {rackLightingEnabled} from '../viewer/types.ts';
import { WalkTools } from './WalkTools.tsx';
import { useApp, type CameraPreset } from '../store/appStore.ts';
import type { ColorMode } from '../viewer/index.ts';
import { Icon } from '../ui/icons.tsx';
import { Select } from '../ui/controls.tsx';
import { PowerOverlayButton } from '../panels/PowerPanel.tsx';
import { useT } from '../i18n/index.ts';
import { shortcutLabel, useShortcuts } from '../app/shortcuts.ts';
import { View2DModePicker, View2DTools } from '../view2d/View2DToolbar.tsx';
import { useReadOnly } from '../ui/Collab.tsx';
import { findCatalogItem } from '@aidc/core';

const CAMERAS: { value: CameraPreset; label: string }[] = [
  { value: 'iso', label: 'shell.camera.iso' }, { value: 'top', label: 'shell.camera.top' }, { value: 'aisle', label: 'shell.camera.aisle' },
  { value: 'hot-aisle', label: 'shell.camera.hotAisle' }, { value: 'overview', label: 'shell.camera.overview' }, { value: 'eye', label: 'shell.camera.eye' },
];

const COLOR_MODES: { value: ColorMode; label: string }[] = [
  { value: 'realistic', label: 'shell.color.realistic' }, { value: 'category', label: 'shell.color.category' }, { value: 'power', label: 'shell.color.power' },
  { value: 'inlet-temp', label: 'shell.color.inletTemp' }, { value: 'wave', label: 'shell.color.wave' }, { value: 'network-role', label: 'shell.color.networkRole' },
];

export function ViewportToolbar({ analysis = false, layersOpen = false, onLayersToggle, thermalAvailable=false, airflowAvailable=false, onOpenThermal }: { analysis?: boolean; layersOpen?: boolean; onLayersToggle?: () => void; thermalAvailable?: boolean; airflowAvailable?: boolean; onOpenThermal?: () => void }) {
  const s = useApp(useShallow((st) => {
    const focusId = !st.previewProject && st.selection.length === 1 ? st.selection[0] : undefined;
    const focused = focusId ? st.project.equipment.find((e) => e.id === focusId) : undefined;
    const canViewRear = !!focused && !!findCatalogItem(focused.catalogId)?.category.endsWith('-rack');
    return {
      overlays: st.overlays,
      colorMode: st.colorMode,
      editMode: st.editMode,
      cameraPreset: st.cameraPreset,
      cameraMode: st.cameraMode,
      hasPreview: !!st.previewProject,
      viewerApi: st.viewerApi,
      view2dMode: st.view2d.mode,
      toggleSplit: st.view2d.toggleSplit,
      focusId,
      canViewRear,
      setOverlays: st.setOverlays,
      setCamera: st.setCamera,
      setCameraMode: st.setCameraMode,
      setEditMode: st.setEditMode,
      setColorMode: st.setColorMode,
      setThermalOverlay: st.setThermalOverlay,
    };
  }));
  const t = useT();
  const readOnly = useReadOnly();
  const bindings = useShortcuts((state) => state.overrides);
  const rackLit=rackLightingEnabled(s.overlays);
  const { overlays, colorMode, editMode, cameraPreset, focusId, canViewRear } = s;
  const splitLabel = t('shell.analysis.splitOpen');

  const overlayBtn = (key: 'containment' | 'ceiling' | 'labels' | 'trays' | 'cables' | 'airflow' | 'equipmentLeds', label: string, available=true) => (
    <button data-overlay={key} disabled={!available} aria-pressed={available&&!!overlays[key]} className={`btn sm ${available&&overlays[key] ? 'active' : ''}`} onClick={() => s.setOverlays({ [key]: !overlays[key] })}>{label}</button>
  );

  return (
    <div className="viewport-toolbar" data-mode={analysis ? '3d' : s.view2dMode}>
      {!analysis && <View2DModePicker />}
      {!analysis && <button className="btn sm" data-viewport-split aria-pressed={false} onClick={() => s.toggleSplit()} title={`${splitLabel} (${shortcutLabel('viewport.split', bindings)})`}>⧉ {splitLabel}</button>}
      {analysis && (
        <>
          <label className="row" style={{gap:6}}><Icon name="camera" size={14}/><Select ariaLabel={t('shell.view.camera')} value={cameraPreset} options={CAMERAS.map((c) => ({ ...c, label: t(c.label) }))} onChange={(val) => s.setCamera(val)} /></label>
          <button
            disabled={s.hasPreview}
            className={`btn sm ${s.cameraMode === 'fly' ? 'active' : ''}`}
            data-fly-toggle
            onClick={() => s.setCameraMode(s.cameraMode === 'fly' ? 'orbit' : 'fly')}
            title={t('shell.viewport.flyTitle', { forward: shortcutLabel('view3d.forward', bindings), back: shortcutLabel('view3d.back', bindings), left: shortcutLabel('view3d.left', bindings), right: shortcutLabel('view3d.right', bindings), yawLeft: shortcutLabel('view3d.yawLeft', bindings), yawRight: shortcutLabel('view3d.yawRight', bindings), lookUp: shortcutLabel('view3d.lookUp', bindings), lookDown: shortcutLabel('view3d.lookDown', bindings) })}
          >
            {s.cameraMode === 'fly' ? t('shell.viewport.flying') : t('shell.viewport.fly')}
          </button>
          {!s.hasPreview && s.cameraMode === 'fly' && <WalkTools />}
          <button className={`btn sm ${layersOpen?'active':''}`} data-layers-toggle aria-expanded={layersOpen} aria-controls="analysis-layers" onClick={onLayersToggle}>{t('shell.view.layers')}</button>
          {focusId && <button className="btn sm" data-analysis-focus disabled={!s.viewerApi} onClick={() => s.viewerApi?.focusEquipment(focusId)}>{t('shell.analysis.focus')}</button>}
          {focusId && canViewRear && <button className="btn sm" data-analysis-rack-rear disabled={!s.viewerApi} onClick={() => s.viewerApi?.focusEquipment(focusId, 'rear')}>{t('shell.analysis.rackRear')}</button>}
          <button className={`btn sm ${editMode ? 'active' : ''}`} aria-pressed={editMode} disabled={readOnly || s.hasPreview} onClick={() => s.setEditMode(!editMode)} title={t('shell.viewport.editTitle', { rotate: shortcutLabel('rotate', bindings) })}><Icon name="move" size={13} />{t('shell.viewport.edit')}</button>
          <div id="analysis-layers" className="layer-controls" hidden={!layersOpen}>
            <details className="layer-display-settings"><summary>{t('shell.layers.display')}</summary><div className="layer-selectors">
              <label>{t('shell.view.color')}<Select value={colorMode} options={COLOR_MODES.map((c) => ({ ...c, label: t(c.label) }))} onChange={(val) => s.setColorMode(val)} /></label>
              <label>{t('shell.view.preset')}<Select value={activeLayerPreset(overlays)} options={[...(Object.keys(LAYER_PRESETS) as LayerPreset[]).map(value=>({value,label:t(`shell.view.${value}`)})),{value:'custom',label:t('shell.view.custom')}]} onChange={value=>{if(value!=='custom'){s.setOverlays(LAYER_PRESETS[value as LayerPreset]);s.setThermalOverlay({mode:'off'});}}} /></label>
            </div></details>
            <div className="layer-toggle-group" data-layer-group="physical" role="group" aria-label={t('shell.layers.physical')}>
              <span>{t('shell.layers.physical')}</span>
              {overlayBtn('containment', t('shell.overlay.containment'))}
              {overlayBtn('ceiling', t('shell.overlay.ceiling'))}
              {overlayBtn('trays', t('shell.overlay.trays'))}
              {overlayBtn('cables', t('shell.overlay.cables'))}
              <button data-overlay="rackLighting" aria-pressed={rackLit}
                className={`btn sm ${rackLit?'active':''}`}
                onClick={()=>s.setOverlays(overlays.rackDemo?{demoLighting:!rackLit}:{rackLighting:!rackLit})}>{t('shell.overlay.rackLighting')}</button>
              {overlayBtn('equipmentLeds', t('shell.overlay.equipmentLeds'))}
              {overlayBtn('labels', t('shell.overlay.labels'))}
              <PowerOverlayButton />
            </div>
            <div className="layer-toggle-group" role="group" aria-label={t('shell.layers.analysis')}>
              <span>{t('shell.layers.analysis')}</span>
              <button data-overlay="rackDemo" aria-pressed={!!overlays.rackDemo} className={`btn sm ${overlays.rackDemo?'active':''}`}
                title={t('shell.overlay.rackDemoHint')} onClick={()=>s.setOverlays({rackDemo:!overlays.rackDemo,demoLighting:undefined})}>{t('shell.overlay.rackDemo')}</button>
              {overlayBtn('airflow', t('shell.overlay.airflow'), airflowAvailable)}
              <button data-overlay="thermal" disabled={!thermalAvailable} aria-pressed={thermalAvailable&&overlays.thermal.mode!=='off'} className={`btn sm ${thermalAvailable&&overlays.thermal.mode!=='off'?'active':''}`} onClick={() => s.setThermalOverlay({ mode: overlays.thermal.mode === 'off' ? 'slice' : 'off' })}>{t('shell.overlay.thermal')}</button>
              {!thermalAvailable&&(onOpenThermal?<button className="btn ghost sm" onClick={onOpenThermal}>{t('shell.layers.openThermal')}</button>:<span>{t('shell.layers.noThermal')}</span>)}
            </div>
          </div>
        </>
      )}
      {!analysis && <View2DTools />}
    </div>
  );
}
