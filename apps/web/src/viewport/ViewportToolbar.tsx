// View controls for the 2D workspace and the explicitly opened 3D analysis window.
import {LAYER_PRESETS,activeLayerPreset,type LayerPreset} from '../viewer/layerPresets.ts';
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
import { useSettings } from '../app/settings.ts';
import { findCatalogItem } from '@aidc/core';

const CAMERAS: { value: CameraPreset; label: string }[] = [
  { value: 'iso', label: 'shell.camera.iso' }, { value: 'top', label: 'shell.camera.top' }, { value: 'aisle', label: 'shell.camera.aisle' },
  { value: 'hot-aisle', label: 'shell.camera.hotAisle' }, { value: 'overview', label: 'shell.camera.overview' }, { value: 'eye', label: 'shell.camera.eye' },
];

const COLOR_MODES: { value: ColorMode; label: string }[] = [
  { value: 'realistic', label: 'shell.color.realistic' }, { value: 'category', label: 'shell.color.category' }, { value: 'power', label: 'shell.color.power' },
  { value: 'inlet-temp', label: 'shell.color.inletTemp' }, { value: 'wave', label: 'shell.color.wave' }, { value: 'network-role', label: 'shell.color.networkRole' },
];

export function ViewportToolbar({ analysis = false, layersOpen = false, onLayersToggle }: { analysis?: boolean; layersOpen?: boolean; onLayersToggle?: () => void }) {
  const s = useApp();
  const t = useT();
  const readOnly = useReadOnly();
  const bindings = useShortcuts((state) => state.overrides);
  const { overlays, colorMode, editMode, cameraPreset } = s;
  const v = s.view2d;
  const splitLabel = t('shell.analysis.splitOpen');
  const focusId = !s.previewProject && s.selection.length === 1 ? s.selection[0] : undefined;
  const focused = focusId ? s.project.equipment.find(e => e.id === focusId) : undefined;
  const canViewRear = focused && findCatalogItem(focused.catalogId)?.category.endsWith('-rack');

  const overlayBtn = (key: 'containment' | 'ceiling' | 'labels' | 'trays' | 'cables' | 'airflow', label: string) => (
    <button data-overlay={key} aria-pressed={!!overlays[key]} className={`btn sm ${overlays[key] ? 'active' : ''}`} onClick={() => s.setOverlays({ [key]: !overlays[key] })}>{label}</button>
  );

  return (
    <div className="viewport-toolbar" data-mode={analysis ? '3d' : v.mode}>
      {!analysis && <View2DModePicker />}
      {!analysis && <button className="btn sm" data-viewport-split aria-pressed={false} onClick={() => v.toggleSplit()} title={`${splitLabel} (${shortcutLabel('viewport.split', bindings)})`}>⧉ {splitLabel}</button>}
      {analysis && (
        <>
          <label className="row" style={{gap:6}}><Icon name="camera" size={14}/><Select ariaLabel={t('shell.view.camera')} value={cameraPreset} options={CAMERAS.map((c) => ({ ...c, label: t(c.label) }))} onChange={(val) => s.setCamera(val)} /></label>
          <button
            disabled={!!s.previewProject}
            className={`btn sm ${s.cameraMode === 'fly' ? 'active' : ''}`}
            data-fly-toggle
            onClick={() => s.setCameraMode(s.cameraMode === 'fly' ? 'orbit' : 'fly')}
            title={t('shell.viewport.flyTitle', { forward: shortcutLabel('view3d.forward', bindings), back: shortcutLabel('view3d.back', bindings), left: shortcutLabel('view3d.left', bindings), right: shortcutLabel('view3d.right', bindings), yawLeft: shortcutLabel('view3d.yawLeft', bindings), yawRight: shortcutLabel('view3d.yawRight', bindings), lookUp: shortcutLabel('view3d.lookUp', bindings), lookDown: shortcutLabel('view3d.lookDown', bindings) })}
          >
            {s.cameraMode === 'fly' ? t('shell.viewport.flying') : t('shell.viewport.fly')}
          </button>
          {!s.previewProject && s.cameraMode === 'fly' && <WalkTools />}
          <div className="glass" style={{ padding: 0, width: 130 }}><Select ariaLabel={t('shell.view.color')} value={colorMode} options={COLOR_MODES.map((c) => ({ ...c, label: t(c.label) }))} onChange={(val) => s.setColorMode(val)} /></div>
          <label className="row" style={{gap:6}}><Select ariaLabel={t('shell.view.preset')} value={activeLayerPreset(overlays)} options={[...Object.keys(LAYER_PRESETS).map(value=>({value,label:t(`shell.view.${value}`)})),{value:'custom',label:t('shell.view.custom')}]} onChange={value=>{if(value!=='custom'){s.setOverlays(LAYER_PRESETS[value as LayerPreset]);s.setThermalOverlay({mode:'off'});}}} /></label>
          <button className={`btn sm ${layersOpen?'active':''}`} data-layers-toggle aria-expanded={layersOpen} aria-controls="analysis-layers" onClick={onLayersToggle}>{t('shell.view.layers')}</button>
          {focusId && <button className="btn sm" data-analysis-focus disabled={!s.viewerApi} onClick={() => s.viewerApi?.focusEquipment(focusId)}>{t('shell.analysis.focus')}</button>}
          {focusId && canViewRear && <button className="btn sm" data-analysis-rack-rear disabled={!s.viewerApi} onClick={() => s.viewerApi?.focusEquipment(focusId, 'rear')}>{t('shell.analysis.rackRear')}</button>}
          <button className="btn sm" data-graphics-open onClick={() => useSettings.getState().show('graphics')}><Icon name="settings" size={13} />{t('settings.graphics')}</button>
          <div id="analysis-layers" className="layer-controls" hidden={!layersOpen}>
            {overlayBtn('containment', t('shell.overlay.containment'))}
            {overlayBtn('ceiling', t('shell.overlay.ceiling'))}
            {overlayBtn('trays', t('shell.overlay.trays'))}
            {overlayBtn('cables', t('shell.overlay.cables'))}
            {overlayBtn('airflow', t('shell.overlay.airflow'))}
            {overlayBtn('labels', t('shell.overlay.labels'))}
            <PowerOverlayButton />
            <button className={`btn sm ${overlays.thermal.mode !== 'off' ? 'active' : ''}`} onClick={() => s.setThermalOverlay({ mode: overlays.thermal.mode === 'off' ? 'slice' : 'off' })}>{t('shell.overlay.thermal')}</button>
          </div>
        </>
      )}
      {!analysis && <View2DTools />}
      {analysis && <button className={`btn sm ${editMode ? 'active' : ''}`} disabled={readOnly || !!s.previewProject} onClick={() => s.setEditMode(!editMode)} title={t('shell.viewport.editTitle', { rotate: shortcutLabel('rotate', bindings) })}><Icon name="move" size={13} />{t('shell.viewport.edit')}</button>}
    </div>
  );
}
