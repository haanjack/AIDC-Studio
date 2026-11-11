import { useEffect, useState } from 'react';
import { useT } from '../i18n/index.ts';
import webPkg from '../../package.json';

/** Application identity, licences, notices and credits, rendered inside Settings. */
const BASE = import.meta.env.BASE_URL ?? '/';
const NOTICES_URL = `${BASE}THIRD_PARTY_NOTICES.txt`;
const CREDITS_URL = `${BASE}assets/CREDITS.json`;
const LICENSE_URL = 'https://www.apache.org/licenses/LICENSE-2.0';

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
  const [noticesOpen, setNoticesOpen] = useState(false);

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

    <section className="about-section" data-about-section="license">
      <h4>{t('about.license.title')}</h4>
      <p className="hint">{t('about.license.body')}</p>
      <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer">{t('about.license.link')}</a>
    </section>

    <section className="about-section" data-about-section="notices">
      <h4>{t('about.notices.title')}</h4>
      <p className="hint">{t('about.notices.body')}</p>
      <details className="about-details" data-about-notices onToggle={(e) => setNoticesOpen(e.currentTarget.open)}>
        <summary>{t('about.notices.link')}</summary>
        {noticesOpen && <NoticesText />}
      </details>
      <a href={NOTICES_URL} download="THIRD_PARTY_NOTICES.txt" data-about-notices-download>{t('about.notices.download')}</a>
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

function NoticesText() {
  const t = useT();
  const [state, setState] = useState<{ text: string } | { error: true } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(NOTICES_URL, { signal: controller.signal })
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.text(); })
      .then((text) => { if (!controller.signal.aborted) setState({ text }); })
      .catch(() => { if (!controller.signal.aborted) setState({ error: true }); });
    return () => controller.abort();
  }, []);
  if (!state) return <p className="hint" role="status">{t('about.notices.loading')}</p>;
  if ('error' in state) return <p className="hint" role="alert">{t('about.notices.error')}</p>;
  return <pre className="about-notices-text" tabIndex={0} aria-label={t('about.notices.title')} data-about-notices-text>{state.text}</pre>;
}
