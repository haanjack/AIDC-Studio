import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Issue, Severity, SpecSource } from '@aidc/core';
import { Icon } from './icons.tsx';
import { useIssueText, useT } from '../i18n/index.ts';
import { isCoolingPlacementIssue, openCoolingPlacement } from '../app/coolingNav.ts';

/** Heading level the next nested Section uses. The panel title is an h2 under the workspace's hidden h1, so a top-level section is an h3 like a card title, and no level is skipped. */
const SectionLevel = createContext(2);

export function Section({ title, actions, children, id }: { title: ReactNode; actions?: ReactNode; children: ReactNode; id?: string }) {
  const level = Math.min(useContext(SectionLevel) + 1, 6);
  const Heading = `h${level}` as 'h2';
  return (
    <SectionLevel.Provider value={level}>
      <div className="section" id={id} tabIndex={id ? -1 : undefined}>
        <div className="section-title">
          <Heading className="section-heading">{title}</Heading>
          <span className="line" aria-hidden="true" />
          {actions}
        </div>
        {children}
      </div>
    </SectionLevel.Provider>
  );
}

export function SearchField({ label, placeholder, value, onChange, guideRegion }: {
  label: string; placeholder: string; value: string; onChange: (value: string) => void; guideRegion?: string;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const clear = () => {
    onChange('');
    input.current?.focus();
  };

  return <div className="row search-field" role="search" aria-label={label} data-assistant-region={guideRegion}>
    <input ref={input} type="search" aria-label={label} placeholder={placeholder} value={value}
      autoComplete="off" onChange={e => onChange(e.target.value)} onKeyDown={e => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing || !value) return;
        e.preventDefault();
        e.stopPropagation();
        clear();
      }} />
    {value && <button type="button" className="btn" data-ro-allow onClick={clear}>{t('ui.search.clear')}</button>}
  </div>;
}

/** Field help and errors stay visible and are associated with the labelled control. */
export function Field({ label, children, hint, error, controlId }: { label: ReactNode; children: ReactNode; hint?: ReactNode; error?: ReactNode; controlId?: string }) {
  const id = useId();
  const hintId = `${controlId ?? id}-hint`;
  const errorId = `${controlId ?? id}-error`;
  const description = [error != null && errorId, hint != null && hintId].filter(Boolean).join(' ');
  useEffect(() => {
    if (!controlId) return;
    const control = document.getElementById(controlId);
    if (description) control?.setAttribute('aria-describedby', description);
    else control?.removeAttribute('aria-describedby');
  }, [controlId, description]);
  return (
    <div className="field" data-field-error={error != null ? '' : undefined}>
      <label htmlFor={controlId}>{label}</label>
      <div>{children}</div>
      {error != null && <div id={errorId} className="field-error"><StatusIcon severity="error" /><span>{error}</span></div>}
      {hint != null && <div id={hintId} className="hint" style={{ marginTop: 3 }}>{hint}</div>}
    </div>
  );
}

/** Commits on blur / Enter so typing doesn't flood undo history and re-analysis. */
export function NumberField({
  id, label, value, onChange, step = 1, min, max, unit, digits, hint, error, disabled, commitOnInput=false, validate, validationMessage, emptyValue,
}: {
  id?: string; label: ReactNode; value: number; onChange: (v: number) => void; step?: number | 'any'; min?: number; max?: number; unit?: string; digits?: number; hint?: ReactNode; error?: ReactNode; disabled?: boolean; commitOnInput?: boolean;
  validate?: (value: number) => boolean; validationMessage?: string;
  /** Explicit sentinel for an optional setting. Required fields restore the last committed value. */
  emptyValue?: number;
}) {
  const generatedId=useId();
  const controlId=id??generatedId;
  const shown = digits != null && Number.isFinite(value) ? Number(value.toFixed(digits)) : value;
  const [text, setText] = useState(String(shown));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { setText(String(shown)); setInvalid(false); }, [shown]);
  const commit = (input: HTMLInputElement) => {
    if (text === String(shown)) return;
    // An unfinished minus sign also produces an empty value, even for optional fields.
    let v = input.validity.badInput ? NaN : text.trim() ? Number(text) : emptyValue ?? NaN;
    if (validate && (!Number.isFinite(v) || !validate(v))) {
      setInvalid(true);
      return setText(String(shown));
    }
    setInvalid(false);
    if (!Number.isFinite(v)) return setText(String(shown));
    if (min != null) v = Math.max(min, v);
    if (max != null) v = Math.min(max, v);
    if (v !== value) onChange(v);
    else setText(String(shown));
  };
  return (
    <Field label={label} hint={invalid ? <span role="alert">{validationMessage}</span> : hint} error={error} controlId={controlId}>
      <div className="with-unit">
        <input
          id={controlId} type="number" value={text} step={step} min={min} max={max} disabled={disabled} aria-invalid={invalid || error != null || undefined}
          onChange={e => {
            const raw = e.target.value;
            setText(raw);
            setInvalid(false);
            if (!commitOnInput || !raw.trim()) return;
            const n = Number(raw);
            if (Number.isFinite(n) && (!validate || validate(n)) && (min == null || n >= min) &&
              (max == null || n <= max) && n !== value) onChange(n);
          }} onBlur={e => commit(e.currentTarget)}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        />
        {unit && <span className="unit">{unit}</span>}
      </div>
    </Field>
  );
}

export function TextField({ label, value, onChange, hint, type = 'text' }: { label: ReactNode; value: string; onChange: (v: string) => void; hint?: ReactNode; type?: 'text' | 'date' }) {
  const controlId=useId();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <Field label={label} hint={hint} controlId={controlId}>
      <input
        id={controlId} type={type} value={text} onChange={(e) => { setText(e.target.value); if (type === 'date') onChange(e.target.value); }}
        onBlur={() => text !== value && onChange(text)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      />
    </Field>
  );
}

export interface Option<T extends string | number> { value: T; label: string; /** optional <optgroup> label; when any option carries one the select renders groups */ group?: string }

export function SelectField<T extends string | number>({ label, value, options, onChange, hint, error, disabled }: { label: ReactNode; value: T; options: Option<T>[]; onChange: (v: T) => void; hint?: ReactNode; error?: ReactNode; disabled?: boolean }) {
  const controlId=useId();
  return (
    <Field label={label} hint={hint} error={error} controlId={controlId}>
      <Select id={controlId} value={value} options={options} onChange={onChange} disabled={disabled} invalid={error != null} />
      {(options.find(o=>o.value===value)?.label.length??0)>35 && <div className="selected-option">{options.find(o=>o.value===value)?.label}</div>}
    </Field>
  );
}

export function Select<T extends string | number>({ value, options, onChange, id, ariaLabel, invalid, disabled }: { id?: string; ariaLabel?:string; value: T; options: Option<T>[]; onChange: (v: T) => void; invalid?: boolean; disabled?: boolean }) {
  return (
    <select id={id} aria-label={ariaLabel} aria-invalid={invalid || undefined} disabled={disabled}
      value={String(value)}
      onChange={(e) => {
        const o = options.find((x) => String(x.value) === e.target.value);
        if (o) onChange(o.value);
      }}
    >
      {options.some((o) => o.group)
        ? [...new Set(options.map((o) => o.group ?? ''))].map((g) => (
          <optgroup key={g} label={g || '\u2014'}>
            {options.filter((o) => (o.group ?? '') === g).map((o) => (
              <option key={String(o.value)} value={String(o.value)}>{o.label}</option>
            ))}
          </optgroup>
        ))
        : options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>{o.label}</option>
        ))}
    </select>
  );
}

export function Toggle({ label, checked, onChange }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function Seg<T extends string | number>({ value, options, onChange, wrap }: { value: T; options: Option<T>[]; onChange: (v: T) => void; /** tab strips: buttons wrap onto more lines instead of clipping */ wrap?: boolean }) {
  return (
    <div className={wrap ? 'seg seg-wrap' : 'seg'} role="radiogroup">
      {options.map((o) => (
        <button key={String(o.value)} role="radio" aria-checked={o.value === value} className={o.value === value ? 'on' : ''} data-ro-allow={wrap ? '' : undefined} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Stat({ label, value, delta, title }: { label: ReactNode; value: ReactNode; delta?: ReactNode; title?: string }) {
  return (
    <div className="stat" title={title}>
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {delta != null && <div className="delta">{delta}</div>}
    </div>
  );
}

/** Ratio meter: severity from utilization (≤85% accent, ≤100% warning, >100% critical). */
export function Meter({ ratio, label }: { ratio: number; label?: string }) {
  const r = Number.isFinite(ratio) ? ratio : 0;
  const cls = r > 1 ? 'bad' : r > 0.85 ? 'warn' : '';
  return (
    <div title={label}>
      <div className={`meter ${cls}`}>
        <div style={{ width: `${Math.min(100, Math.max(0, r * 100))}%` }} />
      </div>
    </div>
  );
}

export function StatusIcon({ severity }: { severity: Severity | 'good' }) {
  const name = severity === 'error' ? 'error' : severity === 'warning' ? 'warning' : severity === 'good' ? 'check' : 'info';
  return <Icon name={name} />;
}

export function StatusLabel({ severity, children }: { severity: Severity | 'good'; children: ReactNode }) {
  return (
    <span className={`status ${severity}`}>
      <StatusIcon severity={severity} />
      {children}
    </span>
  );
}

const DOMAIN_KEY: Record<Issue['domain'], string> = {
  space: 'ui.domain.space', power: 'ui.domain.power', cooling: 'ui.domain.cooling', network: 'ui.domain.network', thermal: 'ui.domain.thermal',
  schedule: 'ui.domain.schedule', cost: 'ui.domain.cost', workload: 'ui.domain.workload', layout: 'ui.domain.layout',
};

export function IssueList({ issues, onRefs, limit, renderAction }: {
  issues: Issue[]; onRefs?: (ids: string[]) => void; limit?: number; renderAction?: (issue: Issue) => ReactNode;
}) {
  const tr = useT();
  const order: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
  const { msg, sug } = useIssueText();
  const sorted = useMemo(() => [...issues].sort((a, b) => order[a.severity] - order[b.severity]), [issues]);
  const shown = limit ? sorted.slice(0, limit) : sorted;
  if (!issues.length)
    return (
      <div className="row" style={{ padding: '6px 0' }}>
        <StatusLabel severity="good">{tr('ui.issue.none')}</StatusLabel>
      </div>
    );
  return (
    <div>
      {shown.map((i) => (
        <div key={i.id} className={`issue ${i.severity}`}>
          <StatusIcon severity={i.severity} />
          <div>
            <div className="dom">{DOMAIN_KEY[i.domain] ? tr(DOMAIN_KEY[i.domain]) : i.domain} · {tr(i.severity === 'error' ? 'ui.severity.error' : i.severity === 'warning' ? 'ui.severity.warning' : 'ui.severity.info')}</div>
            <div className="msg">{msg(i)}</div>
            {sug(i) && <div className="sug">→ {sug(i)}</div>}
            {((onRefs && i.refs && i.refs.length > 0) || renderAction || isCoolingPlacementIssue(i)) && (
              <div className="row wrap" style={{ gap: 10, marginTop: 4 }}>
                {onRefs && i.refs && i.refs.length > 0 && (
                  <button className="btn ghost sm" data-ro-allow onClick={() => onRefs(i.refs!)}>
                    {tr('ui.issue.selectRefs', { n: i.refs.length })}
                  </button>
                )}
                {/* T4 (F8): "install more CDUs / CRAHs" warnings link to the cooling-equipment placement controls */}
                {renderAction ? renderAction(i) : isCoolingPlacementIssue(i) && (
                  <button className="btn ghost sm" data-ro-allow onClick={openCoolingPlacement} data-cooling-goto>
                    {tr('cooling.place.goto')}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      ))}
      {limit && sorted.length > limit && <div className="hint">{tr('ui.issue.more', { n: sorted.length - limit })}</div>}
    </div>
  );
}

export function SourceBadge({ source }: { source: SpecSource }) {
  const tr = useT();
  return <span className={`badge src-${source}`}>{tr(`ui.source.${source}`)}</span>;
}

export interface Column<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  sortValue?: (row: T) => number | string;
  num?: boolean;
  width?: number | string;
}

export function DataTable<T>({
  columns, rows, rowKey, onRowClick, selectedKeys, footer, maxHeight, initialSort,
}: {
  columns: Column<T>[]; rows: T[]; rowKey: (r: T) => string; onRowClick?: (r: T, e: React.MouseEvent) => void; selectedKeys?: string[];
  footer?: ReactNode; maxHeight?: number | string; initialSort?: { key: string; dir: 1 | -1 };
}) {
  const tableId = useId();
  const [sort, setSort] = useState(initialSort ?? null);
  const columnsRef = useRef(columns);
  columnsRef.current = columns;
  const sortKey = sort?.key ?? '';
  const sortDir = sort?.dir ?? 0;
  const sorted = useMemo(() => {
    if (!sortKey || !sortDir) return rows;
    const col = columnsRef.current.find((c) => c.key === sortKey);
    if (!col?.sortValue) return rows;
    const sv = col.sortValue;
    return [...rows].sort((a, b) => {
      const va = sv(a);
      const vb = sv(b);
      return (va < vb ? -1 : va > vb ? 1 : 0) * sortDir;
    });
  }, [rows, sortKey, sortDir]);
  const selected = useMemo(() => new Set(selectedKeys ?? []), [selectedKeys]);
  return (
    <div className="table-wrap" style={{ maxHeight }}>
      <table className="data">
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c.key} scope="col" className={c.num ? 'num' : ''} style={{ width: c.width }}
                aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
              >
                {!c.sortValue ? c.header : typeof c.header !== 'string' && <span id={tableId + c.key}>{c.header}</span>}
                {c.sortValue && (
                  <button type="button" className="table-sort" data-ro-allow
                    aria-labelledby={typeof c.header !== 'string' ? tableId + c.key : undefined}
                    onClick={() => setSort(s => ({ key: c.key, dir: s?.key === c.key && s.dir === -1 ? 1 : -1 }))}>
                    {typeof c.header === 'string' && c.header}
                    <svg width="12" height="14" viewBox="0 0 12 14" aria-hidden="true" fill="currentColor">
                      {sort?.key !== c.key || sort.dir === 1 ? <path d="M2 6l4-5 4 5z"/> : null}
                      {sort?.key !== c.key || sort.dir === -1 ? <path d="M2 8l4 5 4-5z"/> : null}
                    </svg>
                  </button>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => {
            const k = rowKey(r);
            return (
              <tr key={k} className={`${onRowClick ? 'clickable' : ''} ${selected.has(k) ? 'selected' : ''}`} onClick={(e) => onRowClick?.(r, e)}>
                {columns.map((c) => (
                  <td key={c.key} className={c.num ? 'num' : ''}>{c.render(r)}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
        {footer && <tfoot>{footer}</tfoot>}
      </table>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
