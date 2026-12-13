import { useEffect, useState } from 'react';
import { useNativeView } from '../app/nativeView.ts';
import { useT } from '../i18n/index.ts';
import type { ViewerApi } from '../viewer/types.ts';
import type { NativeFieldSource } from '../app/nativeField.ts';

export function NativeViewControls({ viewer, context, exporting, field, containment,blanking }: { viewer: ViewerApi | null; context: string; exporting: boolean; field?: NativeFieldSource; containment?: 'as-designed' | 'none';blanking?:boolean }) {
  const native = useNativeView(), t = useT();
  const [quality, setQuality] = useState<'normal' | 'high'>('normal');
  const [scale, setScale] = useState(1);
  const [backend, setBackend] = useState<'forward_plus' | 'gl_compatibility'>('forward_plus');
  const [includeField, setIncludeField] = useState(true);
  useEffect(() => { void native.connect(); }, []);
  useEffect(() => { native.invalidate(context); }, [context]);
  const session = native.session, active = session && session.phase !== 'closed' && session.phase !== 'error';
  const busy = native.preparing || session?.phase === 'starting' || session?.phase === 'closing';
  const phase = native.preparing ? 'preparing' : session?.phase ?? 'idle';
  return <div className="analysis-native" data-native-view data-native-phase={phase} style={{ padding: '6px 14px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
    <strong>Godot</strong>{/* i18n-allow: engine name */}
    <select data-native-quality aria-label={t('shell.native.quality')} value={quality} disabled={!!busy} onChange={e => setQuality(e.target.value as typeof quality)}>
      <option value="normal">{t('shell.native.normal')}</option><option value="high">{t('shell.native.high')}</option>
    </select>
    <select data-native-scale aria-label={t('shell.native.scale')} value={scale} disabled={!!busy} onChange={e => setScale(Number(e.target.value))}>
      {[.5, .75, 1, 1.25].map(v => <option key={v} value={v}>{v * 100}% 3D</option>)}
    </select>
    <select data-native-backend aria-label={t('shell.native.backend')} value={backend} disabled={!!busy} onChange={e => setBackend(e.target.value as typeof backend)}>
      <option value="forward_plus">Forward+</option><option value="gl_compatibility">Compatibility</option>{/* i18n-allow: renderer names */}
    </select>
    <label title={!field ? t('shell.native.fieldUnavailable') : undefined}><input type="checkbox" data-native-field checked={includeField && !!field} disabled={!!busy || !field} onChange={e => setIncludeField(e.target.checked)} /> {t('shell.native.field')}</label>
    <button className="btn sm" data-native-open disabled={!viewer || !native.available || !!busy || exporting} onClick={() => { if (viewer) void native.open(viewer, context, quality, scale, backend, includeField ? field : undefined, containment,blanking); }}>{t(active ? 'shell.native.update' : 'shell.native.open')}</button>
    {(active || native.preparing) && <button className="btn sm" data-native-close onClick={() => void native.close()}>{t(native.preparing ? 'shell.native.cancel' : 'shell.native.close')}</button>}
    <span role="status" data-native-status>{t(`shell.native.phase.${phase}`)}{session?.adapter && ` · ${session.adapter} / ${session.renderer}`}</span>
    {session?.field && <span data-native-field-status>{t(session.field.caseKind === 'current' ? 'experiments.current' : `experiments.kind.${session.field.caseKind}`)} · {t(session.field.phase === 'ready' ? (session.field.converged ? 'experiments.converged' : 'experiments.unconverged') : 'shell.native.fieldLoading')}</span>}
    {!native.available && native.unavailable && <span className="caption">{t('shell.native.unavailable')} {native.unavailable}</span>}
    {native.error && <span role="alert" data-native-error>{native.error}</span>}
  </div>;
}
