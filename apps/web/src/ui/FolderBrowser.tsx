// Folder picker for the storage dialog (GET /api/settings/browse). Browser security gives a web page no
// native directory picker, so the server lists one folder level at a time (home → down): path bar, up
// button, click-to-enter directory list, and "use this folder". Names only — file names never leave the server.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../app/api.ts';
import { useI18n } from '../i18n/index.ts';
import { useModal } from './useModal.ts';
import { Icon } from './icons.tsx';

export function FolderBrowser({ initialPath, onPick, onClose }: { initialPath?: string; onPick: (path: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLFormElement>(null);
  useModal(ref, onClose);
  const [path, setPath] = useState(initialPath ?? '');
  const [parent, setParent] = useState<string | null>(null);
  const [dirs, setDirs] = useState<{ name: string; path: string }[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reqSeq = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const load = useCallback((p?: string) => {
    const seq = ++reqSeq.current;
    setBusy(true);
    setError(null);
    api
      .browseDirs(p)
      .then((r) => {
        if (!mounted.current || seq !== reqSeq.current) return;
        setPath(r.path);
        setParent(r.parent);
        setDirs(r.dirs);
      })
      .catch((e) => {
        if (!mounted.current || seq !== reqSeq.current) return;
        setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (mounted.current && seq === reqSeq.current) setBusy(false);
      });
  }, []);

  useEffect(() => { load(initialPath); }, [load, initialPath]);

  return (
    <form
      ref={ref}
      className="modal project-modal storage-modal folder-browser"
      role="dialog"
      aria-modal="true"
      aria-labelledby="folder-browser-title"
      data-folder-browser
      onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (path) { onPick(path); onClose(); } }}
    >
      <h2 id="folder-browser-title">{t('project.storage.browse.title')}</h2>
      <div className="row" style={{ alignItems: 'center', gap: 6 }}>
        <button type="button" className="btn ghost sm" disabled={!parent || busy} title={t('project.storage.browse.up')} onClick={() => parent && load(parent)}>
          <Icon name="chevron" size={14} />
        </button>
        <code className="project-storage-path" style={{ flex: 1, textAlign: 'left' }}>{path || '…'}</code>
      </div>
      <div className="folder-list" role="listbox" aria-label={t('project.storage.browse.list')} data-folder-list>
        {busy ? <div className="hint">{t('project.storage.browse.loading')}</div> :
          error ? <div className="hint project-name-error" role="alert">{error}</div> :
          dirs.length === 0 ? <div className="hint">{t('project.storage.browse.empty')}</div> :
          dirs.map((d) => (
            <button type="button" key={d.path} role="option" aria-selected={false} className="folder-entry" onClick={() => load(d.path)} onDoubleClick={() => { onPick(d.path); onClose(); }}>
              <span className="folder-entry-mark">▸</span>{d.name}
            </button>
          ))}
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
        <span className="hint grow" style={{ textAlign: 'left' }}>{t('project.storage.browse.hint')}</span>
        <button type="button" className="btn sm" onClick={onClose}>{t('project.cancel')}</button>
        <button type="submit" className="btn sm primary" disabled={!path || busy} data-folder-select>{t('project.storage.browse.select')}</button>
      </div>
    </form>
  );
}
