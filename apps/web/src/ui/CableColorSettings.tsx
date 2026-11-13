import { useEffect, useMemo, useState } from 'react';
import { CABLE_COLOR_ROLES, normalizeCableColorCodes, resolveCableColorCodes, setCableColorCode, type CableColorRole, type Project } from '@aidc/core';
import { useApp } from '../store/appStore.ts';
import { useT } from '../i18n/index.ts';
import { useReadOnly } from './Collab.tsx';
import { CABLE_APPEARANCE } from '../viewer/cableAppearance.ts';

function CodeRow({ role, project, hallId, disabled }: { role: CableColorRole; project: Project; hallId: string | null; disabled: boolean }) {
  const t = useT();
  const code = resolveCableColorCodes(project, hallId ?? undefined)[role];
  const own = normalizeCableColorCodes(hallId === null ? project.cableColorCodes : project.halls.find(h => h.id === hallId)?.cableColorCodes)[role];
  const [color, setColor] = useState(code.color), [meaning, setMeaning] = useState(code.meaning);
  useEffect(() => { setColor(code.color); setMeaning(code.meaning); }, [code.color, code.meaning]);
  const valid = /^#[0-9a-f]{6}$/i.test(color);
  const changed = color.toLowerCase() !== code.color || meaning.trim() !== code.meaning;
  const label = t(CABLE_APPEARANCE[role].label);
  return <fieldset className="cable-color-row" data-cable-code={role} disabled={disabled}>
    <legend>{label} <small>{t(own ? 'settings.colors.overridden' : hallId ? 'settings.colors.inherited' : 'settings.colors.builtin')}</small></legend>
    <div className="cable-color-edit">
      <input type="color" value={valid ? color : code.color} aria-label={t('settings.colors.pick', { role: label })} data-cable-picker={role} onChange={e => setColor(e.target.value)} />
      <label><span>{t('settings.colors.hex')}</span><input value={color} maxLength={7} spellCheck={false} aria-invalid={!valid} data-cable-hex={role} onChange={e => setColor(e.target.value)} /></label>
      <label><span>{t('settings.colors.meaning')}</span><input value={meaning} maxLength={80} placeholder={label} data-cable-meaning={role} onChange={e => setMeaning(e.target.value)} /></label>
    </div>
    <div className="cable-color-actions">
      {!valid && <small role="alert">{t('settings.colors.invalid')}</small>}
      <button className="btn sm" data-cable-apply={role} disabled={!valid || !changed} onClick={() => useApp.getState().update(d => setCableColorCode(d, hallId, role, { color, meaning }))}>{t('settings.colors.apply')}</button>
      <button className="btn ghost sm" data-cable-reset={role} disabled={!own} onClick={() => useApp.getState().update(d => setCableColorCode(d, hallId, role, undefined))}>{t(hallId ? 'settings.colors.inherit' : 'settings.colors.reset')}</button>
    </div>
  </fieldset>;
}

export function CableColorSettings() {
  const t = useT();
  const project = useApp(s => s.project), currentHall = useApp(s => s.hallId);
  const preview = useApp(s => !!s.previewProject), readOnly = useReadOnly();
  const [scope, setScope] = useState(currentHall);
  const hallId = scope && project.halls.some(h => h.id === scope) ? scope : null;
  const palette = useMemo(() => resolveCableColorCodes(project, hallId ?? undefined), [project, hallId]);
  return <div data-cable-color-settings>
    <label className="settings-field"><span>{t('settings.colors.scope')}</span>
      <select data-cable-color-scope value={hallId ?? ''} data-ro-allow onChange={e => setScope(e.target.value)}>
        <option value="">{t('settings.colors.projectDefault')}</option>
        {project.halls.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
      </select><small>{t('settings.colors.scopeHint')}</small>
    </label>
    {CABLE_COLOR_ROLES.map(role => <CodeRow key={`${hallId ?? 'project'}:${role}`} role={role} project={project} hallId={hallId} disabled={readOnly || preview} />)}
    <div className="cable-role-legend" data-cable-color-preview>{CABLE_COLOR_ROLES.map(role => <span key={role}><i style={{ background: palette[role].color }} />{palette[role].meaning || t(CABLE_APPEARANCE[role].label)}</span>)}</div>
    <p className="hint">{t('settings.colors.previewHint')}</p>
  </div>;
}
