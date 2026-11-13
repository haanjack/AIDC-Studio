import { useT } from '../i18n/index.ts';
import { REFERENCE_VIDEOS, type ReferenceRequest, type ReferenceVideo } from './assets/sceneHandoff.ts';

export function ReferenceCompareControls({ enabled, onEnabled, reference, onChange, disabled }: {
  enabled: boolean; onEnabled(value: boolean): void; reference: ReferenceRequest; onChange(value: ReferenceRequest): void; disabled: boolean;
}) {
  const t = useT();
  return <fieldset className="asset-reference-controls" disabled={disabled}>
    <label className="asset-reference-toggle"><input type="checkbox" data-lab-compare checked={enabled} onChange={e => onEnabled(e.target.checked)} />{t('assetLab.compare')}</label>
    {enabled && <>
      <label>{t('assetLab.reference')}<select data-lab-reference value={reference.video} onChange={e => onChange({ ...reference, video: e.target.value as ReferenceVideo })}>
        {Object.keys(REFERENCE_VIDEOS).map((id, i) => <option key={id} value={id}>{t(`assetLab.reference${i + 1}`)}</option>)}
      </select></label>
      <label>{t('assetLab.referenceTime')}<input data-lab-reference-time type="number" min={0} max={86400} step={1} value={reference.requestedStartSeconds} onChange={e => onChange({ ...reference, requestedStartSeconds: Math.max(0, Math.min(86400, Math.round(Number(e.target.value) || 0))) })} /></label>
      <label>{t('assetLab.reviewNotes')}<textarea data-lab-review-notes rows={4} maxLength={8000} value={reference.notes} onChange={e => onChange({ ...reference, notes: e.target.value })} /></label>
    </>}
  </fieldset>;
}

export function ReferencePlayer({ reference }: { reference: ReferenceRequest }) {
  const t = useT();
  const url = `${REFERENCE_VIDEOS[reference.video]}&t=${reference.requestedStartSeconds}s`;
  return <section className="asset-reference-player" data-lab-reference-player>
    <div className="asset-reference-heading"><strong>{t('assetLab.reference')}</strong><a href={url} target="_blank" rel="noreferrer">{t('assetLab.openVideo')}</a></div>
    <iframe key={`${reference.video}:${reference.requestedStartSeconds}`} title={t('assetLab.reference')} src={`https://www.youtube-nocookie.com/embed/${reference.video}?start=${reference.requestedStartSeconds}&rel=0`} allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
    <p>{t('assetLab.referenceHint')}</p>
  </section>;
}
