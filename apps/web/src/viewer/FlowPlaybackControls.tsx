import { useFlowPlayback } from '../app/flowPlayback.ts';
import { useT } from '../i18n/index.ts';
import type { ScalarField } from './types.ts';
import { fmtNum } from '../app/format.ts';

export function FlowPlaybackControls({ ready, provenance, converged }: {
  ready: boolean; provenance?: ScalarField['provenance']; converged?: boolean;
}) {
  const t = useT(), { options, update } = useFlowPlayback();
  const provisional = ready && provenance === 'solver' && converged === false;
  return <div data-flow-controls data-flow-ready={ready} style={{ position: 'absolute', bottom: 12, right: 12, width: 280, padding: 12, borderRadius: 'var(--radius)', background: 'var(--floating-bg)', border: '1px solid var(--border-strong)', color: 'var(--text-primary)', font: '12px/1.5 system-ui' }}>
    <strong>{t('flow.title')}</strong>
    <div data-flow-source style={provisional ? { color: 'var(--warning)' } : undefined}>
      {provisional ? t('flow.source.unconverged') : ready ? t(`flow.source.${provenance ?? 'imported'}`) : t('flow.missing')}
    </div>
    {ready && <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
      <button className="btn sm" data-flow-pause aria-pressed={options.paused} onClick={() => update({ paused: !options.paused })}>{t(options.paused ? 'flow.resume' : 'flow.pause')}</button>
      <label>{t('flow.speed')} <select data-flow-speed value={options.speed} onChange={e => update({ speed: Number(e.target.value) })}>{[.25, .5, 1, 2, 4].map(v => <option key={v} value={v}>{v}×</option>)}</select></label>
      <label>{t('flow.density')} <select data-flow-density value={options.count} onChange={e => update({ count: Number(e.target.value) })}>{[4000, 10000, 20000].map(v => <option key={v} value={v}>{fmtNum(v)}</option>)}</select></label>
    </div>}
    <small style={{ display: 'block', marginTop: 6, color: 'var(--text-muted)' }}>{t('flow.caption')}</small>
  </div>;
}
