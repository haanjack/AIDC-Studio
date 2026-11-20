import { GRAPHICS_PRESETS, OPEN_USD_RACK_LIMITS, useGraphics, type GraphicsPreset, type GraphicsOptions } from '../app/graphics.ts';
import { useT } from '../i18n/index.ts';
import { useEffect, useState } from 'react';
import { viewerStatus } from '../viewer/status.ts';

function GraphicsRuntime() {
  const t = useT();
  const [runtime, setRuntime] = useState(() => ({ ...viewerStatus }));
  useEffect(() => { const timer = setInterval(() => setRuntime({ ...viewerStatus }), 1000); return () => clearInterval(timer); }, []);
  if (!runtime.active) return null;
  return <div className="graphics-runtime" data-graphics-runtime role="status" aria-live="off">
    <strong>{runtime.suspended?t('settings.graphics.paused'):t('settings.graphics.runtime', { fps: runtime.fps.toFixed(0), resolution: Math.round(runtime.dpr * 100) })}</strong>
    <small>{runtime.renderer}</small>
    <small>{t('settings.graphics.geometry', { calls: runtime.drawCalls, triangles: Math.round(runtime.triangles / 1000) })}</small>
    {runtime.fxLevel > 0 && <p data-graphics-fallback>{t('settings.graphics.fallback')}</p>}
  </div>;
}

export function GraphicsSettings() {
  const t = useT();
  const { options, choose, update } = useGraphics();
  const modified = JSON.stringify(options) !== JSON.stringify(GRAPHICS_PRESETS[options.preset]);
  const toggle = (key: 'adaptive' | 'detailed' | 'ao') => <label className="settings-field">
    <span>{t(`settings.graphics.${key}`)}</span>
    <input type="checkbox" checked={options[key]} data-graphics-option={key} onChange={e => update({ [key]: e.target.checked })} />
    <small>{t(`settings.graphics.${key}Hint`)}</small>
  </label>;
  return <div data-graphics-settings>
    <GraphicsRuntime />
    <label className="settings-field"><span>{t('settings.graphics.preset')}</span>
      <select value={options.preset} data-graphics-preset onChange={e => choose(e.target.value as GraphicsPreset)}>
        {(Object.keys(GRAPHICS_PRESETS) as GraphicsPreset[]).map(value => <option key={value} value={value}>{t(`settings.graphics.${value}`)}{modified && value === options.preset ? ` · ${t('settings.graphics.modified')}` : ''}</option>)}
      </select>
      <small>{t(`settings.graphics.${options.preset}Hint`)}</small>
    </label>
    <label className="settings-field"><span>{t('settings.graphics.resolution')}</span>
      <select value={options.resolution} data-graphics-option="resolution" onChange={e => update({ resolution: Number(e.target.value) })}>
        {[.5, .75, 1, 1.5, 2].map(value => <option key={value} value={value}>{Math.round(value * 100)}%</option>)}
      </select><small>{t('settings.graphics.resolutionHint')}</small>
    </label>
    {toggle('adaptive')}{toggle('detailed')}{toggle('ao')}
    <label className="settings-field"><span>{t('settings.graphics.openUsdRackLimit')}</span>
      <select value={options.openUsdRackLimit} data-graphics-option="openUsdRackLimit"
        onChange={e => update({ openUsdRackLimit: Number(e.target.value) as GraphicsOptions['openUsdRackLimit'] })}>
        {OPEN_USD_RACK_LIMITS.map(value => <option key={value} value={value}>{value || t('settings.graphics.off')}</option>)}
      </select>
      <small>{t('settings.graphics.openUsdRackLimitHint')}</small>
    </label>
    <label className="settings-field"><span>{t('settings.graphics.shadows')}</span>
      <select value={options.shadows} data-graphics-option="shadows" onChange={e => update({ shadows: Number(e.target.value) as GraphicsOptions['shadows'] })}>
        {[0, 1024, 2048, 4096].map(value => <option key={value} value={value}>{value ? `${value} × ${value}` : t('settings.graphics.off')}</option>)}
      </select>
    </label>
    <p className="hint">{t('settings.graphics.assetHint')}</p>
    <a className="btn sm" href="/asset-lab.html" target="_blank" rel="noreferrer">{t('settings.graphics.openLab')}</a>
  </div>;
}
