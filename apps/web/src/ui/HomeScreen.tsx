// Welcome / home screen (VS Code style): start from a template card, reopen a recent project, create a copy from an
// exported project JSON, or jump to storage settings. Shown when startup has nothing to restore (first
// visit) and via the brand button — when a project is loaded it stays loaded underneath, so leaving home is instant.
import { useRef } from 'react';
import { useApp } from '../store/appStore.ts';
import { useI18n } from '../i18n/index.ts';
import { useProjectDialog } from './ProjectMenu.tsx';
import { localProjectOptions } from '../app/projectDrafts.ts';
import { openTutorial } from './HelpDrawer.tsx';
import { Icon } from './icons.tsx';

export function HomeScreen() {
  const { t, date } = useI18n();
  const projects = useApp((s) => s.projects);
  const browserProjects = useApp((s) => s.browserProjects);
  const online = useApp((s) => s.serverOnline);
  const linkedProjectMissing = useApp((s) => s.linkedProjectMissing);
  const recentIds = useApp((s) => s.recentProjectIds);
  const openProject = useApp((s) => s.openProject);
  const dataDirSettings = useApp((s) => s.dataDirSettings);
  const openDialog = useProjectDialog((s) => s.open);
  const fileRef = useRef<HTMLInputElement>(null);

  const when = (iso?: string) => (iso ? date(iso) : '');
  const openOrder = new Map(recentIds.map((id,index)=>[id,index]));
  const browserCopies = localProjectOptions(browserProjects, online);
  const browserIds = new Set(browserCopies.map(p => p.id));
  // A browser entry is named by its kind, with the same words as the project menu and the Browser storage dialog.
  const browserKinds = new Map(browserCopies.map(p => [p.id, p.kind] as const));
  const browserKindLabel = (id: string) => { const kind = browserKinds.get(id); return kind ? t(`project.browser.kind.${kind}`) : ''; };
  const recent = [...browserCopies, ...(online ? projects.filter(p => !browserIds.has(p.id)) : [])].sort((a,b)=>
    (openOrder.get(a.id)??recentIds.length)-(openOrder.get(b.id)??recentIds.length) ||
    (b.savedAt??b.updatedAt??'').localeCompare(a.savedAt??a.updatedAt??'')
  ).slice(0,8);

  const cards: { start: 'empty' | 'example'; icon: Parameters<typeof Icon>[0]['name']; label: string; hint: string }[] = [
    { start: 'empty', icon: 'plus', label: t('shell.home.card.empty'), hint: t('shell.home.card.emptyHint') },
    { start: 'example', icon: 'layout', label: t('shell.home.card.reference'), hint: t('shell.home.card.referenceHint') },
  ];

  return (
    <main className="home" data-home-screen aria-labelledby="home-title">
      <div className="home-inner">
        <div className="home-hero">
          <div className="brand-mark">AI</div>
          <div>
            <h1 id="home-title">AIDC Studio</h1>
            <p className="home-tagline">{t('shell.home.tagline')}</p>
          </div>
        </div>
        {linkedProjectMissing && (
          <div className="home-empty home-alert" role="alert">
            {/* The cause depends on connectivity: only a reachable server can say the project is gone. */}
            <p>{t('shell.loading.linkUnavailable')} {t(online ? 'shell.loading.linkMissing' : 'shell.loading.linkOffline')}</p>
            <span className="home-alert-actions">
              {online && <button type="button" className="btn sm" onClick={() => { void useApp.getState().refreshTrash(); openDialog({ kind: 'trash' }); }}>{t('shell.home.trash')}</button>}
              <button type="button" className="btn sm ghost" onClick={() => fileRef.current?.click()}>{t('shell.home.openFile')}</button>
            </span>
          </div>
        )}

        <section aria-labelledby="home-recent">
          <div className="home-section-head"><h2 id="home-recent">{t('shell.home.recent')}</h2></div>
          {recent.length === 0 ? (
            <p className="home-empty">{t(online ? 'shell.home.recentEmpty' : 'shell.home.recentOffline')}</p>
          ) : (
            <div className="home-recent">
              {recent.map((p) => (
                <button key={p.id} type="button" className="home-recent-item" data-home-recent={p.id} data-browser-copy={browserIds.has(p.id) || undefined} onClick={() => void openProject(p.id, { name: p.name })}>
                  <Icon name="docs" size={20} className="home-project-icon" />
                  <span className="home-project-copy"><strong>{p.name}</strong><span className="hint">{t('project.unit.halls', { n: p.halls ?? 0 })} · {browserIds.has(p.id) ? browserKindLabel(p.id) : t('project.unit.accelerators', { n: p.gpus ?? 0 })}{p.savedBy ? ` · ${p.savedBy}` : ''}</span></span>
                  <time className="home-project-date" dateTime={p.savedAt ?? p.updatedAt}>{when(p.savedAt ?? p.updatedAt)}</time>
                  <Icon name="chevron" size={16} className="home-card-arrow" />
                </button>
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="home-start">
          <div className="home-section-head">
            <h2 id="home-start">{t('shell.home.start')}</h2>
            <button type="button" className="btn home-open-file" onClick={() => fileRef.current?.click()}><Icon name="upload" size={15} />{t('shell.home.openFile')}</button>
          </div>
          <div className="home-cards">
            <button type="button" className="home-card" data-home-card="tutorial" onClick={openTutorial}>
              <Icon name="docs" size={20} className="home-card-icon" />
              <span className="home-card-copy"><strong>{t('shell.tutorial.title')}</strong><span className="hint">{t('shell.tutorial.home')}</span></span>
              <Icon name="chevron" size={16} className="home-card-arrow" />
            </button>
            {cards.map((c) => (
              <button key={c.start} type="button" className="home-card" data-home-card={c.start} onClick={() => openDialog({ kind: 'newWith', start: c.start })}>
                <Icon name={c.icon} size={20} className="home-card-icon" />
                <span className="home-card-copy"><strong>{c.label}</strong><span className="hint">{c.hint}</span></span>
                <Icon name="chevron" size={16} className="home-card-arrow" />
              </button>
            ))}
          </div>
        </section>

        <footer className="home-links">
          <button type="button" className="btn ghost" onClick={() => openDialog({ kind: 'browser' })}><Icon name="docs" size={15} />{t('shell.home.browser')}</button>
          {dataDirSettings && <button type="button" className="btn ghost" onClick={() => openDialog({ kind: 'storage' })}><Icon name="save" size={15} />{t('shell.home.storage')}</button>}
          {online && <button type="button" className="btn ghost" onClick={() => { void useApp.getState().refreshTrash(); openDialog({ kind: 'trash' }); }}><Icon name="trash" size={15} />{t('shell.home.trash')}</button>}
          <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={(e) => { const file = e.target.files?.[0]; if (file) openDialog({ kind: 'import', file }); e.target.value = ''; }} />
        </footer>
      </div>
    </main>
  );
}
