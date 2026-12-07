import { useState } from 'react';
import { DEFAULT_INFERENCE_PRESET, DEFAULT_TRAINING_PRESET, findModelPreset } from '@aidc/core';
import { useT } from '../i18n/index.ts';
import { WORKLOAD_TEMPLATES, type WorkloadTemplate } from '../app/derived.ts';

const groups = { training: new Map<string, WorkloadTemplate[]>(), inference: new Map<string, WorkloadTemplate[]>() };
for (const template of WORKLOAD_TEMPLATES) {
  const preset = findModelPreset(template.presetId);
  if (!preset) continue;
  const branch = groups[template.key.startsWith('inference-') ? 'inference' : 'training'];
  branch.set(preset.org, [...(branch.get(preset.org) ?? []), template]);
}

export function WorkloadChooser({ replacing, onChoose, onCancel }: {
  replacing: boolean;
  onChoose: (template: WorkloadTemplate) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState<WorkloadTemplate>();
  const search = query.trim().toLocaleLowerCase();
  const branches = (['training', 'inference'] as const).map(kind => ({
    kind,
    groups: [...groups[kind]].flatMap(([org, templates]) => {
      const matches = templates.filter(template =>
        `${org} ${findModelPreset(template.presetId)?.name} ${template.label} ${t(`workload.list.${kind}`)}`.toLocaleLowerCase().includes(search),
      );
      return matches.length ? [{ org, templates: matches }] : [];
    }),
    recommended: kind === 'training' ? DEFAULT_TRAINING_PRESET : DEFAULT_INFERENCE_PRESET,
  }));
  return (
    <section id="workload-chooser" className="workload-chooser" aria-labelledby="workload-chooser-title" data-workload-chooser
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}>
      <div className="workload-action-row">
        <h4 id="workload-chooser-title">{t('workload.list.choose')}</h4>
        <button type="button" className="btn ghost sm" onClick={onCancel}>{t('workload.list.cancel')}</button>
      </div>
      <p className="hint">{t(replacing ? 'workload.list.replaceHint' : 'workload.list.addHint')}</p>
      <input type="search" aria-label={t('workload.list.filter')} placeholder={t('workload.list.filter')}
        autoFocus value={query} onChange={event => { setQuery(event.target.value); setPending(undefined); }} />
      <div className="workload-model-tree" key={search ? 'filtered' : 'all'}>
        {branches.map(({ kind, groups: organizations, recommended }) => organizations.length > 0 && (
          <details key={kind} open={search ? true : undefined}>
            <summary>{t(`workload.list.${kind}`)}</summary>
            {organizations.map(({ org, templates }) => (
              <details key={org} open={search ? true : undefined}>
                <summary>{org}</summary>
                {templates.map(template => (
                  <button type="button" className={`btn sm workload-model-option${pending?.key === template.key ? ' active' : ''}`}
                    key={template.key} data-workload-template={template.key}
                    aria-pressed={replacing ? pending?.key === template.key : undefined}
                    onClick={() => replacing ? setPending(template) : onChoose(template)}>
                    {findModelPreset(template.presetId)?.name}
                    {template.presetId === recommended && <span className="hint">{t('workload.list.recommended')}</span>}
                  </button>
                ))}
              </details>
            ))}
          </details>
        ))}
        {!branches.some(branch => branch.groups.length > 0) && <p className="hint">{t('workload.list.noMatches')}</p>}
      </div>
      {pending && <div className="section-actions"><button type="button" className="btn primary sm" data-workload-replace-confirm onClick={() => onChoose(pending)}>
        {t('workload.list.replaceConfirm', { name: findModelPreset(pending.presetId)?.name ?? pending.label })}
      </button></div>}
    </section>
  );
}
