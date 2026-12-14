import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DOC_CHAPTERS, NOS_TARGETS, NOS_TARGET_LABEL, docStrings,
  renderDesignDocumentHtml, usesCableRunExport,
  type DesignNote, type DocSection, type ExportFormat as CoreExportFormat, type Locale, type NosTarget, type Project, type ProjectAnalysis,
} from '@aidc/core';
import { libraryCache, projectLocale, useApp } from '../store/appStore.ts';
import { createDocsWorkerClient, type DocsJob, type DocsJobResult, type DocsWorkerClient } from '../app/docsJobs.ts';
import { api, downloadBlob, downloadText } from '../app/api.ts';
import { createTextSearch, normalizeSearch } from '../app/textSearch.ts';
import { Empty, SearchField, Section, Select } from '../ui/controls.tsx';
import { Icon } from '../ui/icons.tsx';
import { useProjectDialog } from '../ui/ProjectMenu.tsx';
import { Term } from '../ui/Term.tsx';
import { useT } from '../i18n';
import { AcceptanceResults } from './AcceptanceResults.tsx';

const SECTION_IDS: DocSection[] = ['overview', 'site', 'space', 'power', 'cooling', 'network', 'workload', 'cost', 'schedule', 'risk'];

const EXPORTS: CoreExportFormat[] = ['deploy', 'docs', 'drawings', 'usd', 'godot', 'unreal', 'json', 'all'];

const LOCALE_LABEL: Record<Locale, string> = { en: 'English', ko: '한국어' }; // i18n-allow: language endonyms

/** yield to the browser so the busy state paints before the job is posted (generation itself runs in workers/docs.worker.ts) */
const nextFrame = () => new Promise<void>((r) => setTimeout(r, 30));

/**
 * Identifies what the documents are written from: the project as saved, its analysis, the language, the catalog — and the CFD
 * snapshots, which are stored into the project as a record (no new analysis) and read by the rack elevations.
 */
const docsKey = (project: Project, generatedAt: string | undefined, locale: Locale, libraryVersion: number) =>
  `${project.id}|${project.updatedAt}|${generatedAt ?? 'none'}|${locale}|${libraryVersion}|${project.thermalSnapshots?.length ?? 0}:${project.thermalSnapshots?.at(-1)?.id ?? ''}`;

/**
 * A document is written from a project and the analysis of that project, as a pair. While the analysis is being recomputed — in a
 * worker, for the large projects — the store holds the previous one next to the new project. Measured: a rack moved, and a
 * deliverable asked for before the new analysis arrived carried the cable lengths from before the move (BOM total 13,894 m for
 * 13,890 m). Waits for the analysis of the project; null once another project was opened in the meantime.
 */
async function analysisSettled(projectId: string): Promise<{ project: Project; analysis: ProjectAnalysis | null } | null> {
  const settled = () => {
    const state = useApp.getState();
    return state.project.id === projectId && !state.analysisPending ? { project: state.project, analysis: state.analysis } : null;
  };
  const ready = settled();
  if (ready) return ready;
  // another project is open already: there is nothing of this one left to wait for
  if (useApp.getState().project.id !== projectId) return null;
  return new Promise((resolve) => {
    const unsubscribe = useApp.subscribe(() => {
      const pair = settled();
      if (pair) { unsubscribe(); resolve(pair); }
      else if (useApp.getState().project.id !== projectId) { unsubscribe(); resolve(null); }
    });
  });
}

export function DocsPanel() {
  const t = useT();
  const project = useApp((s) => s.project);
  const analysis = useApp((s) => s.analysis);
  const analysisPending = useApp((s) => s.analysisPending);
  const update = useApp((s) => s.update);
  const openProjectDialog = useProjectDialog((s) => s.open);
  const serverOnline = useApp((s) => s.serverOnline);
  const completedThermalMetrics = useApp((s) => (s.thermal.status === 'done' ? s.thermal.metrics : null));
  const libraryVersion = useApp((s) => s.libraryVersion);
  const openAnalysis3D = useApp((s) => s.openAnalysis3D);
  const notify = useApp((s) => s.notify);
  const setLocale = useApp((s) => s.setLocale);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [nosTarget, setNosTarget] = useState<NosTarget>(project.network.scaleOut.fabric.startsWith('ib-') ? 'ib-ufm' : 'sonic');
  const [lastResult, setLastResult] = useState<string | null>(null);
  // a status line or NOS target chosen in another project must not carry over
  const [docsProjectId, setDocsProjectId] = useState(project.id);
  if (docsProjectId !== project.id) {
    setDocsProjectId(project.id);
    setLastResult(null);
    setNosTarget(project.network.scaleOut.fabric.startsWith('ib-') ? 'ib-ufm' : 'sonic');
  }
  const workerRef = useRef<DocsWorkerClient | null>(null);
  useEffect(() => () => workerRef.current?.dispose(), []);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const projectFile = useRef<HTMLInputElement>(null);
  const locale = projectLocale(project);
  const designFile = `${project.id}-design-document-${locale}.html`;
  const projectFileName = `${project.id}.aidc.json`;
  const S = docStrings(locale);
  const isIb = project.network.scaleOut.fabric.startsWith('ib-');
  const cableRunExport = usesCableRunExport(analysis);

  // the document without a worker: not from an analysis that is being recomputed either
  const syncHtml = useMemo(() => {
    if (!analysis || analysisPending || typeof Worker !== 'undefined') return '';
    try {
      const m = completedThermalMetrics;
      return renderDesignDocumentHtml(project, analysis, { locale, includeBom: true, thermal: m ? { maxInletC: m.maxInletC, rciHi: m.rciHi, rti: m.rti } : undefined });
    } catch (e) {
      return `<!doctype html><p>${String((e as Error).message).replace(/[<&]/g, '')}</p>`;
    }
  }, [project, analysis, analysisPending, completedThermalMetrics, locale]);
  const [asyncHtml, setAsyncHtml] = useState<{ key: string; html: string } | null>(null);
  const designKey = `${docsKey(project, analysis?.generatedAt, locale, libraryVersion)}|${completedThermalMetrics ? `${completedThermalMetrics.maxInletC}:${completedThermalMetrics.rciHi}:${completedThermalMetrics.rti}` : 'none'}`;
  useEffect(() => {
    if (!analysis || typeof Worker === 'undefined') return;
    let active = true;
    const m = completedThermalMetrics;
    const thermal = m ? { maxInletC: m.maxInletC, rciHi: m.rciHi, rti: m.rti } : undefined;
    void (async () => {
      // waits while the analysis is being recomputed; that the analysis arrived re-runs this effect with it, and this run is over
      const pair = await analysisSettled(project.id);
      if (!active || !pair) return;
      workerRef.current ??= createDocsWorkerClient();
      workerRef.current
        .run({ key: docsKey(project, analysis.generatedAt, locale, libraryVersion), project, analysis, locale, library: libraryCache, job: { kind: 'design-html', thermal } })
        .then((res) => {
          if (active && res.type === 'html') setAsyncHtml({ key: designKey, html: res.html });
        })
        .catch((e: Error) => {
          if (active) setAsyncHtml({ key: designKey, html: `<!doctype html><p>${String(e.message).replace(/[<&]/g, '')}</p>` });
        });
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designKey, project, analysis, locale, libraryVersion, completedThermalMetrics]);
  const html = typeof Worker === 'undefined' ? syncHtml : (asyncHtml?.key === designKey ? asyncHtml.html : '');

  /**
   * Deliverable jobs run in a module worker (bundle cached there per project / analysis / locale); inline fallback without Worker.
   * A deliverable is written from the project and the analysis of that project as a pair: while the analysis is being recomputed
   * the job waits for it (analysisSettled). Null when another project was opened in the meantime.
   */
  const job = async (j: DocsJob, zipRoot?: string): Promise<DocsJobResult | null> => {
    const pair = await analysisSettled(project.id);
    if (!pair) return null;
    const { analysis: settled, project: current } = pair;
    if (!settled) throw new Error('docs job: no analysis');
    workerRef.current ??= createDocsWorkerClient();
    const key = docsKey(current, settled.generatedAt, locale, libraryVersion);
    return workerRef.current.run({ key, project: current, analysis: settled, locale, library: libraryCache, job: j, zipRoot });
  };

  const run = async (id: string, fn: () => Promise<void> | void, errKey = 'docs.deploy.error') => {
    setBusy(id);
    try {
      await nextFrame();
      await fn();
    } catch (e) {
      notify(t(errKey, { msg: (e as Error).message }), 'error');
    } finally {
      setBusy(null);
    }
  };

  const deployFileName = (path: string) => {
    const base = path.replace(/\.(csv|html|dot)$/, '');
    const ext = path.slice(base.length);
    return `${project.id}-${base}${ext === '.html' ? `-${locale}` : ''}${ext}`;
  };

  const downloadDeployFile = (path: string) =>
    run(`file:${path}`, async () => {
      if (!analysis) return;
      const expectedId = project.id;
      const r = await job({ kind: 'file', path });
      if (!r || useApp.getState().project.id !== expectedId) return;
      const f = r.type === 'file' ? r.file : undefined;
      if (!f) return;
      // finish v2 2차 (QA rack-elevations M5): above 16 SUs rack-elevations.html is an index whose chapters live in rack-elevations/ —
      // download index + chapters together so the links work
      if (path.endsWith('.html') && typeof f.content === 'string' && f.content.includes(`href="${path.replace(/\.html$/, '')}/`)) {
        const root = `${project.id}-${path.replace(/\.html$/, '')}-${locale}`;
        const z = await job({ kind: 'files', path }, root);
        if (!z || useApp.getState().project.id !== expectedId) return;
        if (z.type === 'zip') downloadBlob(z.blob, `${root}.zip`);
        return;
      }
      const type = path.endsWith('.csv') ? 'text/csv;charset=utf-8' : path.endsWith('.html') ? 'text/html;charset=utf-8' : 'text/plain;charset=utf-8';
      const name = deployFileName(path);
      if (typeof f.content === 'string') downloadText(f.content, name, type);
      else downloadBlob(new Blob([f.content as BlobPart], { type }), name);
    });

  const downloadNos = () =>
    run('nos', async () => {
      if (!analysis) return;
      const expectedId = project.id;
      const root = `${project.id}-nos-${nosTarget}`;
      const r = await job({ kind: 'nos', target: nosTarget }, root);
      if (!r || useApp.getState().project.id !== expectedId || r.type !== 'zip') return;
      downloadBlob(r.blob, `${root}.zip`);
      const msg = t('docs.nos.done', { target: NOS_TARGET_LABEL[nosTarget], files: r.files, verify: r.verify ?? 0 });
      setLastResult(msg);
      notify(msg, 'ok');
    });

  const downloadTests = () =>
    run('tests', async () => {
      if (!analysis) return;
      const expectedId = project.id;
      const root = `${project.id}-tests`;
      const r = await job({ kind: 'tests' }, root);
      if (!r || useApp.getState().project.id !== expectedId || r.type !== 'zip') return;
      downloadBlob(r.blob, `${root}.zip`);
      const msg = t('docs.tests.done', { files: r.files, single: r.single ?? 0, cross: r.cross ?? 0 });
      setLastResult(msg);
      notify(msg, 'ok');
    });

  const exportBundle = (format: CoreExportFormat) =>
    run(`export:${format}`, async () => {
      let blob: Blob;
      const expectedId = project.id;
      if (serverOnline) {
        blob = await api.exportBundle(format, project, analysis);
      } else {
        const r = await job({ kind: 'export', format });
        if (!r || r.type !== 'zip') return;
        blob = r.blob;
      }
      if (useApp.getState().project.id !== expectedId) return;
      downloadBlob(blob, `${project.id}-${format}.zip`);
      notify(t('docs.all.done', { format: format.toUpperCase(), suffix: serverOnline ? '' : t('docs.all.offline') }), 'ok');
    }, 'docs.all.failed');

  const printDoc = () => frameRef.current?.contentWindow?.print();
  // polish v2 2차 (QA docs #6): the tab gets a script-free wrapper page whose only content is a sandboxed srcdoc iframe (opaque origin,
  // no scripts), so the document never runs on the app origin even if a future block skipped escaping
  const openTab = () => {
    const attr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const safeLocale = locale === 'ko' ? 'ko' : 'en';
    const wrapper = `<!doctype html><html lang="${safeLocale}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><title>${attr(`${project.name} — ${t('docs.design.title')}`)}</title><style>html,body{margin:0;height:100%;background:#fff}iframe{display:block;border:0;width:100%;height:100%}</style></head><body><iframe sandbox="allow-modals" title="${attr(t('docs.design.title'))}" srcdoc="${attr(html)}"></iframe></body></html>`;
    const url = URL.createObjectURL(new Blob([wrapper], { type: 'text/html;charset=utf-8' }));
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const csvFormat = t('docs.csv');
  const htmlFormat = t('docs.html');
  const deliverables: { key: string; label: string; term?: string; files: { path: string; format: string }[] }[] = [
    { key: 'bom', label: t('docs.deploy.bom'), term: 'bom', files: [
      { path: 'bom-by-wave.csv', format: csvFormat }, { path: 'bom-by-wave.html', format: htmlFormat },
    ] },
    { key: 'rack', label: t('docs.deploy.rack'), term: 'rack-plan', files: [
      { path: 'rack-plan.csv', format: csvFormat }, { path: 'rack-plan.html', format: htmlFormat },
    ] },
    { key: 'rack-elev', label: t('docs.deploy.rackElev'), files: [
      { path: 'rack-summary.csv', format: csvFormat }, { path: 'rack-elevations.html', format: htmlFormat },
      { path: 'rack-contents.csv', format: `${csvFormat} (rack-contents)` },
    ] },
    { key: 'cables', label: t(cableRunExport ? 'docs.deploy.cableRuns' : 'docs.deploy.cables'), files: [
      { path: cableRunExport ? 'cable-runs.csv' : 'cable-schedule.csv', format: csvFormat },
      { path: 'cable-schedule.html', format: htmlFormat },
      ...(cableRunExport ? [] : [{ path: 'topology.dot', format: '.dot' }]),
    ] },
    { key: 'ip', label: t('docs.deploy.ip'), files: [
      { path: 'ip-plan.csv', format: csvFormat }, { path: 'ip-plan.html', format: htmlFormat },
    ] },
    { key: 'inventory', label: t('docs.deploy.inventory'), files: [{ path: 'switch-inventory.csv', format: csvFormat }] },
  ];
  const search = createTextSearch(query);
  const fullNameQuery = normalizeSearch(query);
  const matchesFile = (name: string, ...fields: string[]) =>
    search.matches(name.slice(project.id.length), ...fields) || fullNameQuery === normalizeSearch(name);
  const deployTitle = t('docs.deploy.title');
  const showDesign = matchesFile(designFile, t('docs.design.title'), t('docs.design.print'), t('docs.preview.title'));
  const showNos = matchesFile(`${project.id}-nos-${nosTarget}.zip`, t('docs.nos.title'), t('docs.nos.target'));
  const showTests = matchesFile(`${project.id}-tests.zip`, t('docs.tests.title'))
    || search.matches(t('docs.acceptance.title'), t('docs.acceptance.import'));
  const showProject = matchesFile(projectFileName, t('docs.project.title'), t('docs.project.save'), t('docs.project.load'));
  const showAnalysis = search.matches(t('shell.analysis.export'));
  const filteredDeliverables = deliverables.map(d => ({
    ...d,
    files: d.files.filter(({ path, format }) => matchesFile(deployFileName(path), deployTitle, d.label, format, path)),
  })).filter(d => d.files.length > 0);
  const bundles = EXPORTS.map(format => ({
    format,
    label: t(`docs.export.${format}`),
    description: cableRunExport && format === 'deploy'
      ? t(serverOnline ? 'docs.export.largeDeployDesc' : 'docs.export.largeDeployOfflineDesc')
      : t(`docs.export.${format}Desc`),
  })).filter(({ format, label, description }) =>
    matchesFile(`${project.id}-${format}.zip`, t('docs.all.title'), label, description));
  const resultCount = filteredDeliverables.length + bundles.length
    + [showDesign, showNos, showTests, showProject, showAnalysis].filter(Boolean).length;
  const disabled = !analysis || busy != null;

  return <>
    <div className="docs-search">
      <SearchField label={t('docs.search.label')} placeholder={t('docs.search.placeholder')} value={query} onChange={setQuery} />
      <div role="status">
        {resultCount === 0 ? <Empty>{t('docs.search.empty')}</Empty>
          : search.active ? <span className="hint">{t('docs.search.count', { n: resultCount })}</span> : null}
      </div>
    </div>
    <div className={`grid-auto docs-grid${showDesign ? '' : ' docs-grid-results'}`}>
      <div>
        <div className="card" data-docs-design data-task-primary="docs" hidden={!showDesign}>
          <div className="row" style={{ marginBottom: 6 }}>
            <h3 style={{ margin: 0 }}>{t('docs.design.title')}</h3>
            <span className="grow" />
            <span className="hint">{t('docs.language')}</span>
            <div style={{ width: 110 }}>
              <Select value={locale} options={(['en', 'ko'] as Locale[]).map((l) => ({ value: l, label: LOCALE_LABEL[l] }))} onChange={(v) => setLocale(v)} />
            </div>
          </div>
          <p className="hint" style={{ marginTop: 0 }}>{t('docs.design.desc')} {t('docs.languageHint')}</p>
          <div className="row wrap" style={{ gap: 6 }}>
            <button className="btn sm primary" data-ro-allow disabled={!html} onClick={() => downloadText(html, designFile, 'text/html;charset=utf-8')}><Icon name="docs" size={13} />{t('docs.design.download')}</button>
            <button className="btn sm" data-ro-allow disabled={!html} onClick={printDoc}><Icon name="download" size={13} />{t('docs.design.print')}</button>
            <button className="btn sm" data-ro-allow disabled={!html} onClick={openTab} data-docs-new-tab><Icon name="docs" size={13} />{t('docs.design.newTab')}</button>
          </div>
          <details style={{ marginTop: 8 }}>
            <summary className="hint">{t('docs.design.outline', { lang: LOCALE_LABEL[locale] })}</summary>
            <ol className="hint" style={{ margin: '4px 0 0', paddingLeft: 18 }}>
              {DOC_CHAPTERS.map((c) => <li key={c}>{S.chapters[c].replace(/^\d+\.\s*/, '')}</li>)}
            </ol>
          </details>
        </div>

        <div className="card" data-docs-deploy data-ro-allow hidden={filteredDeliverables.length === 0}>
          <h3>{deployTitle}</h3>
          {!search.active && <p className="hint" style={{ marginTop: 0 }}>{t('docs.deploy.desc')}</p>}
          {filteredDeliverables.map(d => (
            <div key={d.key} className="row wrap docs-export-row">
              <div className="grow">{d.term ? <Term id={d.term}>{d.label}</Term> : d.label}</div>
              <div className="row wrap" style={{ gap: 4 }}>
                {d.files.map(({ path, format }) => (
                  <button key={path} className="btn sm" disabled={disabled} data-deploy-file={path} title={deployFileName(path)}
                    aria-label={`${d.label} · ${format}`} onClick={() => void downloadDeployFile(path)}>
                    <Icon name="download" size={13} />
                    {busy === `file:${path}` ? t('docs.deploy.building') : format}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <p className="hint" style={{ marginBottom: 0 }}>
            {analysis ? t('docs.deploy.summary', { racks: analysis.summary.racks, waves: project.schedule.waves.length }) : t('docs.design.waiting')}
            {filteredDeliverables.some(d => d.key === 'cables') && ` · ${t(cableRunExport ? 'docs.deploy.cableRunsNote' : 'docs.deploy.labelNote')}`}
          </p>
          {filteredDeliverables.some(d => d.key === 'rack-elev') && <p className="hint" style={{ marginBottom: 0 }} data-rack-elev-note>{t('docs.deploy.rackElevNote')}</p>}
        </div>

        <div className="card" data-docs-nos data-ro-allow hidden={!showNos}>
          <h3>{t('docs.nos.title')}</h3>
          <p className="hint" style={{ marginTop: 0 }}>{t('docs.nos.desc')}</p>
          <div className="row" style={{ gap: 6 }}>
            <span className="hint">{t('docs.nos.target')}</span>
            <div className="grow"><Select value={nosTarget} options={NOS_TARGETS.map((x) => ({ value: x, label: NOS_TARGET_LABEL[x] }))} onChange={(v) => setNosTarget(v)} /></div>
            <button className="btn sm primary" disabled={disabled || cableRunExport} onClick={() => void downloadNos()}><Icon name="download" size={13} />{busy === 'nos' ? t('docs.deploy.building') : t('docs.nos.zip')}</button>
          </div>
          {isIb && nosTarget !== 'ib-ufm' && <p className="hint" style={{ marginBottom: 0 }}>{t('docs.nos.ibNote')}</p>}
          {cableRunExport && <p className="hint">{t('docs.deploy.portFilesUnavailable')}</p>}
        </div>

        <div className="card" data-docs-tests data-ro-allow hidden={!showTests}>
          <h3>{t('docs.tests.title')}</h3>
          <p className="hint" style={{ marginTop: 0 }}>{t('docs.tests.desc')}</p>
          <button className="btn sm primary" disabled={disabled || cableRunExport} onClick={() => void downloadTests()}><Icon name="download" size={13} />{busy === 'tests' ? t('docs.deploy.building') : t('docs.tests.zip')}</button>
          {cableRunExport && <p className="hint">{t('docs.deploy.portFilesUnavailable')}</p>}
          {lastResult && <p className="hint" style={{ marginBottom: 0 }} data-docs-last-result>{lastResult}</p>}
          <AcceptanceResults key={project.id} project={project} analysis={analysis} />
        </div>

        <div className="card" data-docs-all data-ro-allow hidden={bundles.length === 0 && !showAnalysis}>
          {bundles.length > 0 && <h3>{t('docs.all.title')}</h3>}
          {bundles.map(({ format, label, description }) => (
            <div key={format} className="row docs-export-row">
              <div className="grow">
                <div>{label}</div>
                <div className="hint">{description}</div>
              </div>
              <button className="btn sm" disabled={busy != null} onClick={() => void exportBundle(format)}>
                <Icon name="download" size={13} />{busy === `export:${format}` ? t('docs.all.building') : 'ZIP'}
              </button>
            </div>
          ))}
          {showAnalysis && <div className="row wrap" style={{ marginTop: bundles.length ? 10 : 0 }}>
            <button className="btn sm" data-ro-allow data-docs-analysis onClick={() => openAnalysis3D()}><Icon name="cube" size={13} />{t('shell.analysis.export')}</button>
          </div>}
        </div>

        <div className="card" hidden={!showProject}>
          <h3>{t('docs.project.title')}</h3>
          <div className="row wrap">
            <button className="btn sm" data-ro-allow onClick={() => downloadText(JSON.stringify(project, null, 2), projectFileName, 'application/json')}><Icon name="save" size={13} />{t('docs.project.save')}</button>
            <button type="button" className="btn sm" onClick={() => projectFile.current?.click()}>
              <Icon name="upload" size={13} />{t('docs.project.load')}
            </button>
            <input ref={projectFile} type="file" accept=".json,application/json" hidden onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) openProjectDialog({ kind: 'import', file });
              e.target.value = '';
            }} />
          </div>
          <p className="hint">{serverOnline ? t('docs.project.online') : t('docs.project.offline')}</p>
        </div>

        <div hidden={search.active}>
          <Section title={t('docs.notes.title')} actions={<button className="btn sm" onClick={() => update((d) => { d.notes.push({ id: `note-${Date.now().toString(36)}`, section: 'risk', title: t('docs.notes.new'), body: '' }); })}><Icon name="plus" size={13} />{t('docs.notes.add')}</button>}>
            {project.notes.map((n) => <NoteEditor key={n.id} note={n} />)}
          </Section>
        </div>
      </div>

      <div className="card docs-preview" hidden={!showDesign} data-docs-preview data-locale={locale}>
        <div className="row" style={{ padding: '8px 12px', borderBottom: '1px solid var(--border)' }}>
          <h3 style={{ margin: 0 }}>{t('docs.preview.title')}</h3>
          <span className="grow" />
          <span className="hint">{LOCALE_LABEL[locale]}</span>
        </div>
        {html ? (
          <iframe
            ref={frameRef}
            title={t('docs.preview.title')}
            sandbox="allow-same-origin allow-modals"
            srcDoc={html}
            style={{ flex: 1, width: '100%', minHeight: 'calc(100vh - 160px)', border: 0, background: 'var(--paper)' }}
          />
        ) : (
          <p className="hint" style={{ padding: 12 }}>{t('docs.design.waiting')}</p>
        )}
      </div>
    </div>
  </>;
}

function NoteEditor({ note }: { note: DesignNote }) {
  const t = useT();
  const projectId = useApp((s) => s.project.id);
  const update = useApp((s) => s.update);
  const set = (patch: Partial<DesignNote>) => update((d) => { const target = d.notes.find((x) => x.id === note.id); if (target) Object.assign(target, patch); });
  return (
    <div className="card">
      <div className="row">
        <div style={{ width: 150 }}><Select value={note.section} options={SECTION_IDS.map((v) => ({ value: v, label: t(`docs.section.${v}`) }))} onChange={(v) => set({ section: v })} /></div>
        <input key={`${projectId}|${note.id}|title|${note.title}`} type="text" defaultValue={note.title} onBlur={(e) => e.target.value !== note.title && set({ title: e.target.value })} />
        <button className="btn ghost sm" onClick={() => update((d) => { d.notes = d.notes.filter((x) => x.id !== note.id); })}><Icon name="trash" size={13} /></button>
      </div>
      <textarea key={`${projectId}|${note.id}|body|${note.body}`} rows={4} style={{ marginTop: 6 }} defaultValue={note.body} onBlur={(e) => e.target.value !== note.body && set({ body: e.target.value })} />
    </div>
  );
}
