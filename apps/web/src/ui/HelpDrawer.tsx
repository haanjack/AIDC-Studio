import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { GLOSSARY, GLOSSARY_DOMAINS, PAGE_HELP_DOCS, findTerm, searchTerms, type GlossaryTerm, type Locale, type PageHelpDoc } from '@aidc/core';
import { useApp, type PageId } from '../store/appStore.ts';
import { useI18n } from '../i18n/index.ts';
import { Markdown } from './markdown.tsx';
import { matchesShortcut, SHORTCUTS, shortcutLabel, useShortcuts, type ShortcutId } from '../app/shortcuts.ts';
import { useSettings } from '../app/settings.ts';
import { UserManual, type ManualPosition } from './UserManual.tsx';
import { Tutorial } from './Tutorial.tsx';

/**
 * Help drawer (S4, PROPOSAL-v2 §3.8; i18n by T8): right-side drawer opened from the topbar '?' with per-page explanations
 * (what the page computes, key inputs, key terms) plus the searchable glossary. Page help text is bilingual data in
 * core (`PAGE_HELP_DOCS`, also indexed by the assistant); chrome strings come from the 'shell' i18n namespace.
 * `openHelpTerm(id)` (used by <Term>) jumps straight to a term. State lives in a tiny local store.
 */
interface HelpState {
  open: boolean;
  tab: 'tutorial' | 'manual' | 'page' | 'glossary';
  termId: string | null;
  query: string;
  domain: string;
  tutorialStep: number;
  setTutorialStep(step: number): void;
  openPage(tab?: 'tutorial' | 'manual' | 'page'): void;
  openTerm(id: string): void;
  close(): void;
  setTab(t: HelpState['tab']): void;
  setTermId(id: string | null): void;
  setQuery(q: string): void;
  setDomain(d: string): void;
}
export const useHelp = create<HelpState>((set) => ({
  open: false,
  tutorialStep: 0,
  setTutorialStep: tutorialStep => set({ tutorialStep }),
  tab: 'page',
  termId: null,
  query: '',
  domain: 'all',
  openPage: (tab = 'page') => set({ open: true, tab, termId: null }),
  openTerm: (id) => set({ open: true, tab: 'glossary', termId: id }),
  close: () => set({ open: false }),
  setTab: (tab) => set({ tab, termId: null }),
  setTermId: (termId) => set({ termId }),
  setQuery: (query) => set({ query, termId: null }),
  setDomain: (domain) => set({ domain, termId: null }),
}));
export const openHelpTerm = (id: string) => {
  useApp.getState().setAssistantOpen(false);
  useHelp.getState().openTerm(id);
};
export const openTutorial = (step = 0) => {
  useApp.getState().setAssistantOpen(false);
  useHelp.setState({ open: true, tab: 'tutorial', termId: null, tutorialStep: step });
};
export const toggleHelp = () => {
  const s = useHelp.getState();
  if (s.open) s.close();
  else {
    useApp.getState().setAssistantOpen(false);
    s.openPage(s.tab === 'tutorial' ? 'tutorial' : useApp.getState().atHome || s.tab === 'manual' ? 'manual' : 'page');
  }
};

/** Per-page help (bilingual data from core). */
export const PAGE_HELP: Record<PageId, PageHelpDoc> = PAGE_HELP_DOCS;

export function HelpButton() {
  const open = useHelp((s) => s.open);
  const { t } = useI18n();
  return (
    <button className={`btn ghost sm ${open ? 'active' : ''}`} title={t('shell.help.buttonTitle')} aria-label={t('shell.help.aria')} data-compact-label={t('shell.help.short')} data-help-button onClick={toggleHelp}>
      <span style={{ fontWeight: 700, fontSize: 14, lineHeight: 1 }}>?</span>
    </button>
  );
}

export function HelpDrawer({ page }: { page: PageId }) {
  const open = useHelp((state) => state.open);
  // r4 stream D: Shift+/ (?) toggles the drawer (shortcut sheet on the page topic); inner scopes that handle the key win
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!matchesShortcut('help', e)) return;
      e.preventDefault();
      toggleHelp();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (!open) return null;
  return <HelpDrawerBody page={page} />;
}

function HelpDrawerBody({ page }: { page: PageId }) {
  const s = useHelp();
  const atHome = useApp((state) => state.atHome);
  const { t, locale } = useI18n();
  const [manualPosition, setManualPosition] = useState<ManualPosition>({ section: 'workflow', step: 0 });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        useHelp.getState().close();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  // Opening the drawer takes focus into it (whatever opened it: button or shortcut), so its tabs and text are reachable
  // at once; closing it hands the focus back to its button, including when it is closed by a pointer.
  const drawer = useRef<HTMLElement>(null);
  useEffect(() => {
    drawer.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    return () => {
      const nextFrame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn: () => void) => setTimeout(fn, 0);
      nextFrame(() => { if (!document.activeElement || document.activeElement === document.body) document.querySelector<HTMLElement>('[data-help-button]')?.focus(); });
    };
  }, []);
  // The page help describes the workspace page on screen, and the start screen is not one: there the tab waits for a
  // workspace, and a drawer that was opened on it shows the manual instead.
  const tab = atHome && s.tab === 'page' ? 'manual' : s.tab;
  const help = PAGE_HELP[page];
  return (
    <aside ref={drawer} className="help-drawer" role="dialog" aria-label={t('shell.help.aria')} data-help-drawer data-help-tab={tab}>
      <div className="help-head">
        <div className="seg" role="tablist" aria-label={t('shell.help.aria')}>
          <button role="tab" aria-selected={tab === 'tutorial'} className={tab === 'tutorial' ? 'on' : ''} onClick={() => s.setTab('tutorial')}>{t('shell.tutorial.title')}</button>
          <button role="tab" aria-selected={tab === 'manual'} className={tab === 'manual' ? 'on' : ''} onClick={() => s.setTab('manual')}>{t('shell.help.manual')}</button>
          {!atHome && <button role="tab" aria-selected={tab === 'page'} className={tab === 'page' ? 'on' : ''} onClick={() => s.setTab('page')}>{t('shell.help.thisPage')}</button>}
          <button role="tab" aria-selected={tab === 'glossary'} className={tab === 'glossary' ? 'on' : ''} onClick={() => s.setTab('glossary')}>{t('shell.help.glossary', { n: GLOSSARY.length })}</button>
        </div>
        <button className="btn ghost sm" onClick={s.close} aria-label={t('shell.help.close')}>✕</button>
      </div>
      <div className="help-body" key={tab}>
        {tab === 'tutorial' && <Tutorial step={s.tutorialStep} onChange={s.setTutorialStep} onClose={s.close} />}
        {tab === 'manual' && <UserManual locale={locale} position={manualPosition} onChange={setManualPosition} onClose={s.close} />}
        {tab === 'page' && <><PageHelpView help={help} locale={locale} onTerm={(id) => s.openTerm(id)} /><ShortcutBlock page={page} /></>}
        {tab === 'glossary' && (s.termId ? <TermDetail id={s.termId} onBack={() => s.setTermId(null)} onTerm={(id) => s.openTerm(id)} /> : <GlossaryList />)}
      </div>
    </aside>
  );
}

/** The help sheet reads the same bindings that dispatch keyboard actions. */
function ShortcutBlock({ page }: { page: PageId }) {
  const { t } = useI18n();
  const overrides = useShortcuts((s) => s.overrides);
  const ids = (Object.keys(SHORTCUTS) as ShortcutId[]).filter((id) => SHORTCUTS[id].scope !== 'drawings' || page === 'drawings');
  return <div className="help-section" data-help-shortcuts={page}>
    <div className="section-title"><span>{t('settings.keyboard')}</span><span className="line" /></div>
    <button className="btn sm" onClick={() => useSettings.getState().show('keyboard')}>{t('settings.customize')}</button>
    <table className="help-keys"><tbody>{ids.map((id) => <tr key={id}>
      <td><kbd>{shortcutLabel(id, overrides)}</kbd></td><td>{t(`settings.action.${id}`)}</td>
    </tr>)}</tbody></table>
    <p className="hint">{t('settings.fixedKeys')}</p>
  </div>;
}

function PageHelpView({ help, locale, onTerm }: { help: PageHelpDoc; locale: Locale; onTerm: (id: string) => void }) {
  const { t } = useI18n();
  return (
    <div>
      <h2 className="help-title">{help.title[locale]}</h2>
      <div className="help-section">
        <div className="section-title"><span>{t('shell.help.computes')}</span><span className="line" /></div>
        <p>{help.computes[locale]}</p>
      </div>
      <div className="help-section">
        <div className="section-title"><span>{t('shell.help.inputs')}</span><span className="line" /></div>
        <ul>{help.inputs.map((x) => <li key={x.en}>{x[locale]}</li>)}</ul>
      </div>
      {help.tips && (
        <div className="help-section">
          <div className="section-title"><span>{t('shell.help.tips')}</span><span className="line" /></div>
          <ul>{help.tips.map((x) => <li key={x.en}>{x[locale]}</li>)}</ul>
        </div>
      )}
      <div className="help-section">
        <div className="section-title"><span>{t('shell.help.keyTerms')}</span><span className="line" /></div>
        <div className="help-terms">
          {help.terms.map((id) => {
            const term = findTerm(id);
            if (!term) return null;
            return (
              <button key={id} className="help-term" onClick={() => onTerm(id)}>
                <span className="help-term-ko">{term.term[locale]}</span>
                <span className="help-term-short">{term.short[locale]}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function GlossaryList() {
  const query = useHelp((s) => s.query);
  const domain = useHelp((s) => s.domain);
  const setQuery = useHelp((s) => s.setQuery);
  const setDomain = useHelp((s) => s.setDomain);
  const openTerm = useHelp((s) => s.openTerm);
  const { t, locale } = useI18n();
  const other: Locale = locale === 'ko' ? 'en' : 'ko';
  const list = useMemo(() => {
    const hits = new Map<string, GlossaryTerm>();
    for (const x of [...searchTerms(query, locale), ...searchTerms(query, other)]) hits.set(x.id, x);
    return [...hits.values()].filter((x) => domain === 'all' || (x.domain ?? 'general') === domain);
  }, [query, domain, locale, other]);
  return (
    <div>
      <div className="row" style={{ marginBottom: 8 }}>
        <input type="text" placeholder={t('shell.help.search')} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t('shell.help.search')} />
      </div>
      <div className="row wrap" style={{ marginBottom: 10 }}>
        <button className={`btn sm ${domain === 'all' ? 'active' : ''}`} onClick={() => setDomain('all')}>{t('shell.help.all')}</button>
        {GLOSSARY_DOMAINS.map((d) => <button key={d} className={`btn sm ${domain === d ? 'active' : ''}`} onClick={() => setDomain(d)}>{t(`shell.domain.${d}`)}</button>)}
      </div>
      <div className="help-list">
        {list.map((x) => (
          <button key={x.id} className="help-term" onClick={() => openTerm(x.id)}>
            <span className="help-term-ko">{x.term[locale]} <small className="muted">{x.term[other]}</small></span>
            <span className="help-term-short">{x.short[locale]}</span>
          </button>
        ))}
        {!list.length && <div className="empty">{t('shell.help.noResults')}</div>}
      </div>
    </div>
  );
}

function TermDetail({ id, onBack, onTerm }: { id: string; onBack: () => void; onTerm: (id: string) => void }) {
  const { t, locale } = useI18n();
  const term: GlossaryTerm | undefined = findTerm(id);
  const [lang, setLang] = useState<Locale>(locale);
  useEffect(() => setLang(locale), [locale, id]);
  if (!term) return <div className="empty">{t('shell.help.unknownTerm', { id })}</div>;
  return (
    <div data-term-detail={id}>
      <div className="row" style={{ marginBottom: 8 }}>
        <button className="btn ghost sm" onClick={onBack}>{t('shell.help.back')}</button>
        <span className="grow" />
        <div className="seg"><button className={lang === 'ko' ? 'on' : ''} onClick={() => setLang('ko')}>KO</button><button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>EN</button></div>
      </div>
      <h2 className="help-title">{term.term[lang]}</h2>
      <div className="muted" style={{ marginBottom: 8 }}>{lang === 'ko' ? term.term.en : term.term.ko}{term.domain ? ` · ${t(`shell.domain.${term.domain}`)}` : ''}</div>
      <p style={{ fontSize: 13.5, lineHeight: 1.6 }}>{term.short[lang]}</p>
      {term.long && <div className="md" style={{ fontSize: 13 }}><Markdown source={term.long[lang]} /></div>}
      {term.related?.length ? (
        <div className="help-section">
          <div className="section-title"><span>{t('shell.help.related')}</span><span className="line" /></div>
          <div className="row wrap">
            {term.related.map((r) => { const rt = findTerm(r); return rt ? <button key={r} className="btn sm" onClick={() => onTerm(r)}>{rt.term[lang]}</button> : null; })}
          </div>
        </div>
      ) : null}
      {term.aliases?.length ? <div className="hint" style={{ marginTop: 8 }}>{t('shell.help.aliases', { list: term.aliases.join(', ') })}</div> : null}
      {term.sources?.length ? (
        <div className="help-section">
          <div className="section-title"><span>{t('shell.help.sources')}</span><span className="line" /></div>
          <ul className="hint">{term.sources.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      ) : null}
    </div>
  );
}
