import { useEffect, useRef, useState } from 'react';
import { RELEASES_URL, releaseAssetNames, versionFromReleaseTag, type LatestRelease, type ReleaseRuntime } from '@aidc/core';
import { api } from '../app/api.ts';
import { useT } from '../i18n/index.ts';
import webPkg from '../../package.json';

/** Application identity, licences, notices and credits, rendered inside Settings. */
const BASE = import.meta.env.BASE_URL ?? '/';
const CREDITS_URL = `${BASE}assets/CREDITS.json`;

/** AIDC Studio's own generated assets (CREDITS.json licence 'MIT (AIDC Studio original)') are counted, not listed. */
export const isOwnCredit = (c: AssetCredit): boolean => /AIDC Studio original/i.test(c.license ?? '');

export interface AssetCredit {
  name: string;
  author?: string;
  license?: string;
  source?: string;
  note?: string;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Accepts the CREDITS.json shapes we expect: an array, `{ assets | credits | items: [...] }`, or a `{ path: entry }` map. */
export function normalizeCredits(json: unknown): AssetCredit[] {
  if (!json || typeof json !== 'object') return [];
  const o = json as Record<string, unknown>;
  const list: [string | undefined, unknown][] = Array.isArray(json)
    ? json.map((e) => [undefined, e])
    : Array.isArray(o.assets) ? (o.assets as unknown[]).map((e) => [undefined, e])
    : Array.isArray(o.credits) ? (o.credits as unknown[]).map((e) => [undefined, e])
    : Array.isArray(o.items) ? (o.items as unknown[]).map((e) => [undefined, e])
    : Object.entries(o).filter(([k, v]) => !k.startsWith('_') && v && typeof v === 'object');
  const out: AssetCredit[] = [];
  for (const [key, raw] of list) {
    if (!raw || typeof raw !== 'object') continue;
    const e = raw as Record<string, unknown>;
    const name = str(e.name) ?? str(e.title) ?? str(e.asset) ?? str(e.file) ?? str(e.path) ?? key;
    if (!name) continue;
    const src = e.source && typeof e.source === 'object' ? (e.source as Record<string, unknown>) : undefined;
    out.push({
      name,
      author: str(e.author) ?? str(e.creator) ?? str(e.authors) ?? (Array.isArray(e.authors) ? (e.authors as unknown[]).filter((a) => typeof a === 'string').join(', ') : undefined),
      license: str(e.license) ?? str(e.licence) ?? str(e.spdx),
      source: str(e.sourcePage) ?? str(e.url) ?? str(e.sourceUrl) ?? (typeof e.source === 'string' ? str(e.source) : str(src?.url)),
      note: str(e.note) ?? str(e.credit) ?? str(e.attribution),
    });
  }
  return out;
}

export function AboutContent() {
  const t = useT();
  const [credits, setCredits] = useState<AssetCredit[] | null | 'loading'>('loading');

  useEffect(() => {
    const controller = new AbortController();
    fetch(CREDITS_URL, { signal: controller.signal })
      .then((r) => r.ok ? r.json() : null)
      .then((json) => { if (!controller.signal.aborted) setCredits(json === null ? null : normalizeCredits(json)); })
      .catch(() => { if (!controller.signal.aborted) setCredits(null); });
    return () => controller.abort();
  }, []);

  return <div className="about-content" data-about-content>
    <div className="about-identity">
      <strong>AIDC Studio</strong>
      <span className="hint mono">{t('about.version', { version: webPkg.version })}</span>
      <p className="secondary">{t('about.tagline')}</p>
    </div>

    <ReleaseUpdates />

    <section className="about-section" data-about-section="license">
      <h4>{t('about.license.title')}</h4>
      <p className="hint">{t('about.license.body')}</p>
      <LegalDocument file="LICENSE.txt" label={t('about.license.link')} />
      <LegalDocument file="NOTICE.txt" label={t('about.license.notice')} />
    </section>

    <section className="about-section" data-about-section="notices">
      <h4>{t('about.notices.title')}</h4>
      <p className="hint">{t('about.notices.body')}</p>
      <LegalDocument file="THIRD_PARTY_NOTICES.txt" label={t('about.notices.link')} />
    </section>

    {credits !== null && <details className="about-details about-section" data-about-section="credits">
      <summary>{t('about.credits.title')}</summary>
      {credits === 'loading' ? <p className="hint">{t('about.credits.loading')}</p>
        : credits.filter((c) => !isOwnCredit(c)).length === 0 ? <p className="hint">{t('about.credits.none')}</p>
        : <ul className="about-credits">{credits.filter((c) => !isOwnCredit(c)).map((c, i) => <li key={`${c.name}-${i}`}>
          <span>{c.name}</span>
          {c.author && <span className="hint">{t('about.credits.author', { author: c.author })}</span>}
          {c.license && <span className="hint">{t('about.credits.license', { license: c.license })}</span>}
          {c.note && <span className="hint">{c.note}</span>}
          {c.source && /^https?:\/\//.test(c.source) && <a href={c.source} target="_blank" rel="noopener noreferrer">{t('about.credits.source')}</a>}
        </li>)}</ul>}
      {credits !== 'loading' && credits.some(isOwnCredit) && <p className="hint" data-about-own-assets>{t('about.credits.own', { count: credits.filter(isOwnCredit).length })}</p>}
    </details>}

    <details className="about-details about-section" data-about-section="trademarks">
      <summary>{t('about.trademarks.title')}</summary>
      <p className="hint">{t('about.trademarks.body')}</p>
      <p className="hint">{t('about.trademarks.nonAffiliation')}</p>
    </details>

    <details className="about-details about-section" data-about-section="standards">
      <summary>{t('standards.ui.about.title')}</summary>
      <p className="hint" data-standards-notice>{t('standards.ui.about.notice')}</p>
    </details>
  </div>;
}

function ReleaseUpdates() {
  const t = useT();
  const [runtime, setRuntime] = useState<{ version: string; releaseRuntime?: ReleaseRuntime }>();
  const [latest, setLatest] = useState<LatestRelease | 'checking' | 'unavailable'>();
  const check = useRef<AbortController | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    api.releaseRuntime(controller.signal).then(value => { if (!controller.signal.aborted) setRuntime(value); }).catch(() => undefined);
    return () => { controller.abort(); check.current?.abort(); };
  }, []);

  const checkUpdates = async () => {
    const controller = new AbortController();
    check.current?.abort();
    check.current = controller;
    setLatest('checking');
    try {
      const { release } = await api.latestRelease(controller.signal);
      if (!controller.signal.aborted) setLatest(release ?? 'unavailable');
    } catch { if (!controller.signal.aborted) setLatest('unavailable'); }
  };

  const installed = runtime?.releaseRuntime;
  const platform = installed?.platform;
  const platformLabel = platform === 'win32' || platform === 'linux' || platform === 'darwin' ? platform : 'other';
  const currentVersion = runtime?.version ?? webPkg.version;
  const latestTag = typeof latest === 'object' ? latest.tag : undefined;
  const latestVersion = versionFromReleaseTag(latestTag);
  const tag = latestVersion ? latestTag : `v${currentVersion}`;
  const files = installed ? releaseAssetNames(latestVersion ?? currentVersion, installed) : [];
  const downloads = latestVersion && typeof latest === 'object' ? files.filter(file => latest.assets.includes(file)) : files;
  return <section className="about-section" data-about-section="updates">
    <h4>{t('about.update.title')}</h4>
    {installed && <p data-release-edition>
      {t(`about.update.edition.${installed.edition}`)} · {t(`about.update.platform.${platformLabel}`)} · {installed.arch}
      {runtime?.version !== webPkg.version && <> · {t('about.update.serverVersion', { version: currentVersion })}</>}
    </p>}
    <div className="row wrap about-update-actions">
      <button type="button" className="btn sm" disabled={latest === 'checking'} onClick={() => void checkUpdates()}>{t(latest === 'checking' ? 'about.update.checking' : 'about.update.check')}</button>
      <a href={latestVersion ? `${RELEASES_URL}/tag/${tag}` : `${RELEASES_URL}/latest`} target="_blank" rel="noreferrer">{t('about.update.github')}</a>
    </div>
    {latestVersion && <p role="status">{t('about.update.latest', { tag: latestTag! })}</p>}
    {latest === 'unavailable' && <p className="hint" role="status">{t('about.update.unavailable')}</p>}
    {downloads.length > 0 && <div className="about-update-files">
      <p className="hint">{t(latestVersion ? 'about.update.releaseFiles' : 'about.update.installedFiles', { tag: tag! })}</p>
      <ul>{downloads.map(name => <li key={name}><a href={`${RELEASES_URL}/download/${tag}/${name}`} target="_blank" rel="noreferrer">{name}</a></li>)}</ul>
    </div>}
  </section>;
}

function LegalDocument({ file, label }: { file: string; label: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const url = `${BASE}${file}`;
  return <>
    <details className="about-details" data-about-notices={file} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>{label}</summary>
      {open && <LegalDocumentText url={url} label={label} />}
    </details>
    <a href={url} download={file} data-about-notices-download={file}>{t('about.notices.download', { file })}</a>
  </>;
}

function LegalDocumentText({ url, label }: { url: string; label: string }) {
  const t = useT();
  const [state, setState] = useState<{ text: string } | { error: true } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then((r) => {
        if (!r.ok || r.headers.get('content-type')?.includes('text/html')) throw new Error(`Unable to load ${url}`);
        return r.text();
      })
      .then((text) => { if (!controller.signal.aborted) setState({ text }); })
      .catch(() => { if (!controller.signal.aborted) setState({ error: true }); });
    return () => controller.abort();
  }, [url]);
  if (!state) return <p className="hint" role="status">{t('about.notices.loading')}</p>;
  if ('error' in state) return <p className="hint" role="alert">{t('about.notices.error')}</p>;
  return <pre className="about-notices-text" tabIndex={0} aria-label={label} data-about-notices-text>{state.text}</pre>;
}
