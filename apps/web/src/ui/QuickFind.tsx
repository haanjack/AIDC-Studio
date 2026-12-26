import { Command } from 'cmdk';
import { useLayoutEffect, useRef, useState } from 'react';
import { createTextSearch } from '../app/textSearch.ts';
import { SIMULATION_KINDS, useSimulationNav, type SimulationKind } from '../app/simulationNav.ts';
import { translate, useI18n } from '../i18n/index.ts';
import { useApp, type PageId } from '../store/appStore.ts';
import { Icon, type IconName } from './icons.tsx';
import './quickFind.css';

interface Page { id: PageId; icon: IconName; label: string; title: string; sub: string }

const terms: Record<SimulationKind, string> = {
  workload: 'P/D prefill decode inference training throughput 추론 학습 처리량 TTFT TPOT SLO',
  energy: 'IT power PUE kWh 전력 소비 열수지',
  network: 'Rail RoCE NIC bandwidth topology cable 대역폭 토폴로지 케이블',
  hydraulics: 'CDU pump flow pressure 배관 유량 펌프 압력',
  cfd: 'CFD CRAC airflow temperature 온도 기류',
  operations: 'UPS outage failure maintenance 정전 장애 정비',
};

// Take a snapshot only when opening. A closed disclosure is searchable, an inactive tab is not.
function panelFields() {
  return Array.from(document.querySelectorAll<HTMLLabelElement>('.panel-body .field > label[for]')).flatMap(label => {
    const el = label.control;
    if (!el || el.matches(':disabled, [type=hidden]') || el.closest('[hidden], [inert], [aria-hidden=true]')) return [];
    const name = label.textContent?.trim();
    const group = label.closest('[role=group][aria-label]')?.getAttribute('aria-label')
      ?? label.closest('details')?.querySelector(':scope > summary')?.textContent?.trim();
    return name ? [{ el, name, group }] : [];
  });
}

function reveal(el: HTMLElement) {
  if (!el.isConnected) return;
  for (let d = el.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
  el.scrollIntoView({ block: 'center', inline: 'nearest' });
  el.focus({ preventScroll: true });
}

export default function QuickFind({ pages, current, close, navigate }: {
  pages: Page[]; current: PageId; close: () => void; navigate: (to: PageId) => void;
}) {
  const { t, locale } = useI18n();
  const other = (key: string) => translate(locale === 'ko' ? 'en' : 'ko', key);
  const ref = useRef<HTMLDialogElement>(null);
  const [fields] = useState(panelFields);
  const [query, setQuery] = useState('');
  const search = createTextSearch(query);
  const matches = search.active ? fields.filter(f => search.matches(f.name, f.group)) : [];
  const studies = SIMULATION_KINDS.filter(id => {
    const key = 'workflow.sim.' + id;
    return search.matches(t(key), other(key), terms[id]);
  });
  const destinations = pages.filter(p => search.matches(t(p.label), t(p.sub), t(p.title), t('shell.nav.hint.' + p.id), other(p.label), other(p.sub), other('shell.nav.hint.' + p.id)));
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector('input')?.focus();
    return () => dialog.close();
  }, []);
  const go = (id: PageId, study?: SimulationKind) => {
    close();
    if (study) useSimulationNav.getState().setKind(study);
    navigate(id);
    if (study || id === current) requestAnimationFrame(() => document.querySelector('.panel-body')?.scrollTo(0, 0));
  };
  return <dialog ref={ref} aria-label={t('settings.action.quickFind')} className="quick-find"
    onCancel={close} onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <Command label={t('settings.action.quickFind')} shouldFilter={false} loop>
      <div className="quick-find-input">
        <Icon name="search" size={19}/>
        <Command.Input placeholder={t('shell.quick.placeholder')} value={query} onValueChange={setQuery} />
        <button type="button" className="btn ghost sm" onClick={close} onKeyDown={e => e.stopPropagation()} aria-label={t('shell.quick.close')}>Esc</button>
      </div>
      <Command.List>
        {!matches.length && !studies.length && !destinations.length && <p role="status">{t('shell.quick.empty')}</p>}
        {matches.length > 0 && <Command.Group heading={t('shell.quick.fields')}>
          {matches.map(({ el, name, group }) => <Command.Item key={el.id} value={'field-' + el.id}
            onSelect={() => {
              close();
              useApp.getState().setPanelCollapsed(false);
              requestAnimationFrame(() => reveal(el));
            }}>
            <Icon name="settings" size={16}/><span>{name}</span><small>{group ?? t('shell.nav.' + current)}</small>
          </Command.Item>)}
        </Command.Group>}
        {studies.length > 0 && <Command.Group heading={t('workflow.sim.title')}>
          {studies.map(id => <Command.Item key={id} value={'study-' + id} onSelect={() => go('simulation', id)}>
            <Icon name="play" size={15}/><span>{t('workflow.sim.' + id)}</span>
          </Command.Item>)}
        </Command.Group>}
        {destinations.length > 0 && <Command.Group heading={t('shell.quick.pages')}>
          {destinations.map(p => <Command.Item key={p.id} value={'page-' + p.id} onSelect={() => go(p.id)}>
            <Icon name={p.icon} size={16}/><span>{t(p.label)}</span><small>{t('shell.nav.hint.' + p.id)}</small>
          </Command.Item>)}
        </Command.Group>}
      </Command.List>
      <footer>{t('shell.quick.hint')}</footer>
    </Command>
  </dialog>;
}
