import { useEffect, useRef } from 'react';
import { openSimulation } from '../app/simulationNav.ts';
import { useT } from '../i18n/index.ts';
import { useApp } from '../store/appStore.ts';
import { useProjectDialog } from './ProjectMenu.tsx';

export const STEPS = ['project', 'layout', 'view', 'workload', 'cooling', 'review'] as const;

export function Tutorial({ step, onChange, onClose }: {
  step: number;
  onChange: (step: number) => void;
  onClose: () => void;
}) {
  const t = useT();
  const atHome = useApp(state => state.atHome);
  const projectLoading = useApp(state => state.projectLoading);
  const current = STEPS[step];
  const last = step === STEPS.length - 1;
  const root = useRef<HTMLDivElement>(null);
  const app = useApp.getState();
  useEffect(() => {
    root.current?.querySelector('select')?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    root.current?.closest('.help-body')?.scrollTo({ top: 0 });
  }, [step]);

  const visit = (action: () => void, fullscreen = false) => {
    action();
    if (fullscreen || !window.matchMedia('(min-width: 1200px)').matches) onClose();
  };
  const createSample = () => {
    useProjectDialog.getState().open({
      kind: 'newWith', start: 'example', example: { id: 'mi355x', count: 128 },
      onCreated: () => onChange(1),
    });
  };
  const actions = {
    project: [{ label: 'create', run: createSample }],
    layout: [
      { label: 'compute', run: () => visit(() => app.setPage('architecture')) },
      { label: 'layout', run: () => visit(() => app.setPage('layout')) },
    ],
    view: [{ label: 'view', run: () => visit(app.openAnalysis3D, true) }],
    workload: [
      { label: 'workload', run: () => visit(() => app.setPage('workload')) },
      { label: 'performance', run: () => visit(() => openSimulation('workload')) },
    ],
    cooling: [
      { label: 'air', run: () => visit(() => openSimulation('cfd')) },
      { label: 'water', run: () => visit(() => openSimulation('hydraulics')) },
    ],
    review: [{ label: 'review', run: () => visit(() => app.setPage('overview')) }],
  }[current];

  return (
    <div ref={root} className="tutorial" data-tutorial data-tutorial-step={current}>
      <label className="manual-step">
        <span>{t('shell.manual.step')}</span>
        <select value={step} onChange={event => onChange(Number(event.target.value))}>
          {STEPS.map((id, index) => <option key={id} value={index}>{index + 1}. {t(`shell.tutorial.${id}.title`)}</option>)}
        </select>
      </label>
      <div aria-live="polite" className="tutorial-instructions">
        <h2 className="help-title">{t(`shell.tutorial.${current}.title`)}</h2>
        <ol>
          <li>{t(`shell.tutorial.${current}.first`)}</li>
          <li>{t(`shell.tutorial.${current}.second`)}</li>
        </ol>
      </div>
      <div className="tutorial-actions">
        {actions.map((action, index) => (
          <button key={action.label} className={`btn sm${index === 0 ? ' primary' : ''}`} disabled={!!projectLoading || (current !== 'project' && atHome)} onClick={action.run}>
            {t(`shell.tutorial.action.${action.label}`)}
          </button>
        ))}
      </div>
      {current !== 'project' && atHome && <p className="hint">{t('shell.tutorial.projectNeeded')}</p>}
      <p className="hint tutorial-check">{t(`shell.tutorial.${current}.check`)}</p>
      <div className="manual-step-actions">
        <button className="btn sm" disabled={step === 0} onClick={() => onChange(step - 1)}>{t('shell.manual.previous')}</button>
        <button className="btn sm" data-tutorial-next onClick={() => last ? onClose() : onChange(step + 1)}>
          {t(last ? 'shell.tutorial.finish' : 'shell.manual.next')}
        </button>
      </div>
    </div>
  );
}
