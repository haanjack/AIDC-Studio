import {useMemo, useRef, useState} from 'react';
import {cablePortReview, validCablePhysicalMap, type Project, type ProjectAnalysis} from '@aidc/core';
import {downloadText} from '../app/api.ts';
import {useI18n} from '../i18n/index.ts';
import {useApp} from '../store/appStore.ts';

export function CablePhysicalMapPanel({project, analysis, hallId, readOnly}: {project: Project; analysis: ProjectAnalysis; hallId: string; readOnly: boolean}) {
  const {t, num} = useI18n();
  const [open, setOpen] = useState(false), [error, setError] = useState(false);
  const review = useMemo(() => open ? cablePortReview(project, analysis, hallId) : undefined, [open, project, analysis, hallId]);
  const latest = useRef(0), locked = useRef(readOnly);
  locked.current = readOnly;
  const label = (key: string) => t('cabling.map.' + key);
  const importFile = async (file: File) => {
    const request = ++latest.current;
    try {
      const data = JSON.parse(await file.text());
      if (!validCablePhysicalMap(data) || ('forProject' in data && data.forProject !== project.id)) throw new Error();
      const state = useApp.getState();
      if (state.project.id !== project.id || state.previewProject || locked.current || request !== latest.current) return;
      state.update(d => {d.cablePhysicalMap = {schema: data.schema, positions: data.positions, breakouts: data.breakouts};});
      setError(false);
    } catch { if (request === latest.current) setError(true); }
  };
  return <details data-physical-map onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{label('title')}</summary>
    {review && <>
      <p>{t('cabling.map.summary', {planned: num(review.positionCounts['management-planning'] ?? 0),
        mapped: num(review.positionCounts['source-mapped'] ?? 0), missing: num(review.positionCounts.unmapped ?? 0),
        verified: num(review.sharedCages.filter(g => g.breakout === 'documented').length), total: num(review.sharedCages.length)})}</p>
      <p className="hint">{label('instructions')}</p>
      <div className="row wrap">
        <button className="btn sm" data-ro-allow onClick={() => downloadText(JSON.stringify(review.template(), null, 2), 'physical-map.json', 'application/json')}>{label('download')}</button>
        <label>{label('import')} <input type="file" accept=".json,application/json" disabled={readOnly} onChange={e => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (file) void importFile(file);
        }}/></label>
      </div>
      {error && <p role="alert">{label('invalid')}</p>}
      {review.rejected.length > 0 && <details><summary>{label('stale')} ({num(review.rejected.length)})</summary>
        <ul>{review.rejected.map(r => <li key={JSON.stringify([r.equipmentId, r.portOrCage, r.reason])}>{r.equipmentId} {r.portOrCage} · {label(r.reason)}</li>)}</ul>
      </details>}
    </>}
  </details>;
}
