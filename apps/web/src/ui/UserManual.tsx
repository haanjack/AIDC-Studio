import { useEffect, useRef } from 'react';
import type { Locale } from '@aidc/core';
import { useApp, type PageId } from '../store/appStore.ts';
import { useT } from '../i18n/index.ts';
import { Markdown } from './markdown.tsx';
import { PanelTabs } from './PanelTabs.tsx';
import workflowEn from '../../../../docs/guides/USER-MANUAL.md?raw';
import workflowKo from '../../../../docs/guides/USER-MANUAL.ko.md?raw';
import featuresEn from '../../../../docs/guides/USER-MANUAL-FEATURES.md?raw';
import featuresKo from '../../../../docs/guides/USER-MANUAL-FEATURES.ko.md?raw';
import referenceEn from '../../../../docs/guides/USER-MANUAL-REFERENCE.md?raw';
import referenceKo from '../../../../docs/guides/USER-MANUAL-REFERENCE.ko.md?raw';

type Section = 'workflow' | 'features' | 'reference';
export interface ManualPosition {
  section: Section;
  step: number;
}

function chapters(source: string) {
  return source.split(/^## /m).slice(1).map((section) => {
    const [title, ...lines] = section.trim().split('\n');
    return { title, body: lines.join('\n').trim() };
  });
}

const DOCUMENTS = {
  en: { workflow: chapters(workflowEn), features: chapters(featuresEn), reference: referenceEn },
  ko: { workflow: chapters(workflowKo), features: chapters(featuresKo), reference: referenceKo },
};
const STEP_PAGES: readonly ('home' | PageId)[] = ['home', 'site', 'layout', 'workload', 'power', 'cooling', 'docs'];

export function UserManual({ locale, position, onChange, onClose }: {
  locale: Locale;
  position: ManualPosition;
  onChange: (position: ManualPosition) => void;
  onClose: () => void;
}) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const { section, step } = position;
  const { workflow, features, reference } = DOCUMENTS[locale];
  const chapter = workflow[step];
  const page = STEP_PAGES[step];
  const selectStep = (next: number) => onChange({ section, step: next });

  useEffect(() => {
    root.current?.closest('.help-body')?.scrollTo({ top: 0 });
  }, [section, step]);

  const openPage = () => {
    const app = useApp.getState();
    app.setHome(page === 'home');
    if (page !== 'home' && app.page !== page) app.setPage(page);
    if (!window.matchMedia('(min-width: 1200px)').matches) onClose();
  };

  return (
    <div ref={root} className="user-manual" lang={locale} data-user-manual>
      <PanelTabs label={t('shell.help.manual')} value={section}
        options={(['workflow', 'features', 'reference'] as const).map((value) => ({ value, label: t(`shell.manual.${value}`) }))}
        onChange={(value) => onChange({ section: value as Section, step })}>
        {section === 'workflow' && (
          <div data-manual-workflow>
            <label className="manual-step">
              <span>{t('shell.manual.step')}</span>
              <select value={step} onChange={(event) => selectStep(Number(event.target.value))}>
                {workflow.map((item, index) => <option key={item.title} value={index}>{item.title}</option>)}
              </select>
            </label>
            <button className="btn sm" data-manual-open-page onClick={openPage}>
              {t('shell.manual.openPage', { name: t(page === 'home' ? 'shell.manual.home' : `shell.nav.${page}`) })}
            </button>
            <Markdown source={`## ${chapter.title}\n\n${chapter.body}`} />
            <div className="manual-step-actions">
              <button className="btn sm" disabled={step === 0} onClick={() => selectStep(step - 1)}>{t('shell.manual.previous')}</button>
              <button className="btn sm" data-manual-next disabled={step === workflow.length - 1} onClick={() => selectStep(step + 1)}>{t('shell.manual.next')}</button>
            </div>
          </div>
        )}
        {section === 'features' && features.map(({ title, body }) => (
          <details className="manual-feature" key={title}>
            <summary>{title}</summary>
            <Markdown source={body} />
          </details>
        ))}
        {section === 'reference' && <Markdown source={reference} />}
      </PanelTabs>
    </div>
  );
}
