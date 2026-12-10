'use client';

import { useCallback, useEffect, useState, useTransition } from 'react';
import { saveSettings } from './actions.ts';
import type { SettingsField } from '../../lib/settings.ts';
import { UndoBar, type Undoable } from '../UndoBar.tsx';

type Values = Record<SettingsField, string>;

function Field({
  name,
  label,
  hint,
  money,
  values,
  errors,
  onChange,
}: {
  name: SettingsField;
  label: string;
  hint?: string;
  money?: boolean;
  values: Values;
  errors: Partial<Values>;
  onChange: (name: SettingsField, value: string) => void;
}) {
  const id = `s-${name}`;
  const error = errors[name];
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && (
        <div className="hint" id={`${id}-hint`}>
          {hint}
        </div>
      )}
      <div className="input-wrap" data-invalid={error ? 'true' : undefined}>
        {money && (
          <span className="prefix" aria-hidden="true">
            Rp
          </span>
        )}
        <input
          id={id}
          value={values[name]}
          onChange={(e) => onChange(name, e.target.value)}
          inputMode={money ? 'numeric' : undefined}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={[hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined}
        />
      </div>
      {error && (
        <div className="error" id={`${id}-error`}>
          {error}
        </div>
      )}
    </div>
  );
}

/** Club name, prices, the weekly fixed cost and the weekly target. Saved in one change, with Undo. */
export function SettingsForm({ initial }: { initial: Values }) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Partial<Values>>({});
  const [error, setError] = useState<string | null>(null);
  const [change, setChange] = useState<Undoable | null>(null);
  const [pending, startTransition] = useTransition();
  const close = useCallback(() => setChange(null), []);
  // After a save or an Undo the page sends the saved values: show them.
  const saved = JSON.stringify(initial);
  useEffect(() => setValues(JSON.parse(saved) as Values), [saved]);
  const onChange = (name: SettingsField, value: string) => setValues((v) => ({ ...v, [name]: value }));
  const field = { values, errors, onChange };

  return (
    <form
      className="form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          const r = await saveSettings(values);
          setErrors(r.errors ?? {});
          if (r.error) setError(r.error);
          else if (r.auditId) setChange({ auditId: r.auditId, summary: r.summary! });
        });
      }}
    >
      <fieldset className="fieldset">
        <legend className="display h-section">Club</legend>
        <Field name="name" label="Club name" {...field} />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="display h-section">Prices</legend>
        <div className="small" style={{ marginTop: -8 }}>
          For new sessions. Past sessions keep the price they were played at; a player can also have their own price.
        </div>
        <div className="grid-2">
          <Field name="memberPrice" label="Member" money {...field} />
          <Field name="reclubPrice" label="Guest (Reclub)" money {...field} />
        </div>
      </fieldset>

      <fieldset className="fieldset">
        <legend className="display h-section">Each week</legend>
        <div className="grid-2">
          <Field name="fixedCostName" label="Fixed cost" hint="Like GOR or court rent" {...field} />
          <Field name="fixedCost" label="Amount" hint="Added to every new session" money {...field} />
        </div>
        <Field name="weeklyTarget" label="Weekly target" hint="What a session should bring in. Below it, organizers can chip in." money {...field} />
      </fieldset>

      {error && (
        <div className="notice notice-bad" role="alert">
          {error}
        </div>
      )}
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Saving…' : 'Save'}
      </button>
      <UndoBar change={change} onClose={close} />
    </form>
  );
}
