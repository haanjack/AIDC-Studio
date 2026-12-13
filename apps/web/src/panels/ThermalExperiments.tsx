import { useThermalExperiments, experimentBundle } from '../app/thermalExperiments.ts';
import { useApp } from '../store/appStore.ts';
import { useT } from '../i18n/index.ts';
import { downloadBlob } from '../view2d/runtime.ts';
import { Section } from '../ui/controls.tsx';

export function ThermalExperiments() {
  const t = useT(), experiments = useThermalExperiments(), thermal = useApp(s => s.thermal);
  const session = experiments.session, base = session?.cases[0]?.result?.metrics;
  return <Section title={t('experiments.title')}>
    <div className="card" data-thermal-experiments>
      <p>{t('experiments.intro')}</p>
      <div className="row wrap" style={{ gap: 8 }} data-ro-allow>
        <button className="btn primary" data-experiments-run disabled={!!session?.running || thermal.status === 'running'} onClick={experiments.start}>{t('experiments.run')}</button>
        {session?.running && <button className="btn danger" data-experiments-cancel onClick={experiments.cancel}>{t('experiments.cancel')}</button>}
        {session && <button className="btn" data-experiments-export disabled={session.running} onClick={() => downloadBlob(new Blob([JSON.stringify(experimentBundle(session))], { type: 'application/json' }), `thermal-experiments-${session.id}.json`)}>{t('experiments.export')}</button>}
      </div>
      {experiments.error && <p role="alert">{experiments.error}</p>}
      {session && <div data-experiments-state={session.stale ? 'stale' : session.running ? 'running' : 'finished'}>
        {session.stale && <p role="status" data-experiments-stale>{t('experiments.stale')}</p>}
        <div className="table-wrap" style={{ marginBlockStart: 'var(--card-space)' }}>
          <table className="data"><thead><tr>
            <th>{t('experiments.case')}</th><th>{t('experiments.status')}</th><th className="num">{t('experiments.inlet')}</th><th className="num">Δ °C</th><th className="num">{t('experiments.heat')}</th><th className="num">{t('experiments.balance')}</th><th className="num">{t('experiments.coolers')}</th><th />
          </tr></thead><tbody>
            {session.cases.map(c => {
              const m = c.result?.metrics;
              return <tr key={c.kind} data-experiment-case={c.kind} data-experiment-status={c.status}>
                <td>{t(`experiments.kind.${c.kind}`)}</td>
                <td>{c.status === 'done' ? t(m?.converged ? 'experiments.converged' : 'experiments.unconverged') : t(`experiments.status.${c.status}`)}{c.status === 'running' && c.progress ? ` · ${c.progress.step}` : ''}</td>
                <td className="num">{m ? `${m.maxInletC.toFixed(2)} °C` : '—'}</td>
                <td className="num">{m && base ? `${m.maxInletC - base.maxInletC >= 0 ? '+' : ''}${(m.maxInletC - base.maxInletC).toFixed(2)}` : '—'}</td>
                <td className="num">{m ? `${m.airHeatKW.toFixed(1)} kW` : '—'}</td><td className="num">{m ? `${(m.balanceError * 100).toFixed(1)}%` : '—'}</td><td className="num">{m?.coolers.length ?? '—'}</td>
                <td><button className="btn sm" data-ro-allow data-experiment-open={c.kind} disabled={!m || session.stale} onClick={() => {
                  experiments.select(c.kind);
                  const app = useApp.getState(); app.setOverlays({ airflow: true }); app.setThermalOverlay({ mode: 'slice' }); app.openAnalysis3D();
                }}>{t('experiments.view')}</button></td>
              </tr>;
            })}
          </tbody></table>
        </div>
        <details style={{ marginTop: 12 }}><summary>{t('experiments.inputs')}</summary>
          <div className="caption">{session.baseline.solverVersion} · {session.at} · {session.baseline.options.cellSize} m</div>
          {session.cases.map(c => <div key={c.kind} style={{ marginTop: 8, overflowWrap: 'anywhere' }}><strong>{t(`experiments.kind.${c.kind}`)}</strong><div>SHA256 {c.sha256 || '—'}</div>{c.changedIds.length > 0 && <small>{c.changedIds.map(id => session.baseline.project.equipment.find(e => e.id === id)?.tag ?? id).join(', ')}</small>}{c.error && <div role="alert">{c.error}</div>}</div>)}
        </details>
      </div>}
      <p className="caption">{t('experiments.caption')}</p>
    </div>
  </Section>;
}
