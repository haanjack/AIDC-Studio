import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from '../i18n/index.ts';
import { useWidth } from './charts.tsx';
import { StickyOffset } from './PanelTabs.tsx';
import { Splitter } from './Splitter.tsx';
import './studyLayout.css';

const layoutKey = 'aidc:study-layout';
const widthKey = 'aidc:study-input-width';
function preference(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function remember(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* The current view still works. */ }
}

/** Keep fields mounted while the user changes layout or opens the floor plan. */
export function StudyLayout({ actions, inputs, hasResult, children }: {
  actions: ReactNode; inputs: ReactNode; hasResult: boolean; children: ReactNode;
}) {
  const t = useT();
  const offset = useContext(StickyOffset);
  const [root, width] = useWidth<HTMLDivElement>();
  const [stacked, setStacked] = useState(() => preference(layoutKey) === 'stacked');
  const [preferred, setPreferred] = useState(() => Number(preference(widthKey)) || 0);
  const wide = width >= 1080, split = wide && !stacked;
  const max = Math.min(640, width - 690);
  const automatic = Math.min(520, Math.round(width * .32));
  const size = Math.min(max, Math.max(370, preferred || automatic));
  const output = useRef<HTMLDivElement>(null);
  const previous = useRef(hasResult);

  useLayoutEffect(() => {
    // A newly completed run can be below the fold in the narrow 2D sidebar.
    const el = output.current;
    const panel = el?.closest('.panel-body');
    if (!previous.current && hasResult && el && panel &&
      el.getBoundingClientRect().top > panel.getBoundingClientRect().bottom - 180) {
      el.scrollIntoView({ block: 'start' });
    }
    previous.current = hasResult;
  }, [hasResult]);

  return <div ref={root} className="study-layout" style={{ scrollMarginTop: offset + 8 }}>
    <div className="study-toolbar" data-wide={wide || undefined} data-ro-allow style={{ top: offset - 12 }}>
      {wide && <div className="seg study-layout-options" role="group" aria-label={t('shell.study.layout')}>
        {(['split', 'stacked'] as const).map(layout =>
          <button key={layout} type="button" className="btn sm" aria-pressed={stacked === (layout === 'stacked')}
            onClick={() => { setStacked(layout === 'stacked'); remember(layoutKey, layout); }}>{t('shell.study.' + layout)}</button>)}
      </div>}
      <div className="section-actions">{actions}</div>
    </div>
    <div className="study-body" data-layout={split ? 'split' : 'stacked'}
      style={split ? { gridTemplateColumns: size + 'px auto minmax(0,1fr)' } : undefined}>
      <div className="study-inputs workspace-settings">{inputs}</div>
      {split && <Splitter value={size} min={370} max={max} thickness={12} defaultValue={Math.max(370, automatic)}
        ariaLabel={t('shell.study.resize')} onChange={setPreferred} onCommit={v => remember(widthKey, String(v))}/>}
      <div className="study-output" ref={output} style={{ scrollMarginTop: offset + (wide ? 68 : 8) }}>
        {!split && hasResult && <button className="btn sm" data-ro-allow type="button" onClick={() => {
          root.current?.scrollIntoView({ block: 'start' });
          root.current?.querySelector<HTMLElement>('.study-inputs summary')?.focus({ preventScroll: true });
        }}>{t('shell.study.back')}</button>}
        {children}
      </div>
    </div>
  </div>;
}
