// The equipment tag identifies the rack in its hall: deploy deliverables address a rack end as H<hall>.<tag>-U<u>, so two racks
// of one hall must not share one. The field therefore applies one rule — not blank, and not carried by another rack of the hall.
// An invalid value is shown with an error and not saved (Escape restores the current tag), like the hall-name field.
import { useEffect, useId, useState, type ReactNode } from 'react';
import { equipmentTagTaken, type EquipmentInstance, type Project } from '@aidc/core';
import { useT } from '../i18n/index.ts';

export function EquipmentTagField({ project, equipment, label, onCommit }: {
  project: Project;
  equipment: EquipmentInstance;
  label: ReactNode;
  /** receives the trimmed tag when a valid value is committed */
  onCommit: (tag: string) => void;
}) {
  const t = useT();
  const id = useId();
  const [text, setText] = useState(equipment.tag);
  useEffect(() => setText(equipment.tag), [equipment.id, equipment.tag]);
  const trimmed = text.trim();
  const blank = !trimmed;
  const taken = !blank && equipmentTagTaken(project, equipment.hallId, trimmed, equipment.id);
  const invalid = blank || taken;
  const commit = () => {
    if (invalid || trimmed === equipment.tag) return;
    onCommit(trimmed);
  };
  const errId = `${id}-error`;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id} type="text" value={text} data-equipment-tag aria-invalid={invalid || undefined} aria-describedby={invalid ? errId : undefined}
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setText(equipment.tag);
        }}
      />
      {invalid && <span id={errId} className="hint" role="alert" data-equipment-tag-error={blank ? 'blank' : 'taken'} style={{ margin: 0, color: 'var(--error-text)' }}>{t(blank ? 'layout.sel.tagBlank' : 'layout.sel.tagTaken', { tag: trimmed })}</span>}
    </div>
  );
}
