'use client';

import { useActionState } from 'react';
import { createClub, type SetupState } from './actions.ts';
import type { ClubField } from '../../lib/clubForm.ts';

interface FieldProps {
  name: ClubField;
  label: string;
  hint?: string;
  state: SetupState;
  defaultValue: string;
  money?: boolean;
  autoComplete?: string;
}

function Field({ name, label, hint, state, defaultValue, money, autoComplete }: FieldProps) {
  const error = state.errors?.[name];
  const id = `f-${name}`;
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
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
          name={name}
          defaultValue={state.values?.[name] ?? defaultValue}
          inputMode={money ? 'numeric' : undefined}
          autoComplete={autoComplete ?? 'off'}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          required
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

export function SetupForm({ defaults }: { defaults: Record<ClubField, string> }) {
  const [state, action, pending] = useActionState(createClub, {});

  return (
    <form action={action} className="form" noValidate>
      <fieldset className="fieldset">
        <legend className="display h-section">Your club</legend>
        <Field name="name" label="Club name" state={state} defaultValue={defaults.name} autoComplete="organization" />
        <Field
          name="holderName"
          label="Your name on payments"
          hint="Players who transfer to you are sorted under this name."
          state={state}
          defaultValue={defaults.holderName}
          autoComplete="given-name"
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="display h-section">Prices</legend>
        <div className="small" style={{ marginTop: -8 }}>
          Defaults you can change. Past sessions keep the price they were played at.
        </div>
        <div className="grid-2">
          <Field name="memberPrice" label="Member" money state={state} defaultValue={defaults.memberPrice} />
          <Field name="reclubPrice" label="Guest (Reclub)" money state={state} defaultValue={defaults.reclubPrice} />
        </div>
        <Field
          name="fixedCost"
          label="Weekly court cost"
          hint="Added to every new session as an expense. Name it and change it later in Settings."
          money
          state={state}
          defaultValue={defaults.fixedCost}
        />
      </fieldset>

      {state.formError && (
        <div className="error" role="alert" style={{ color: 'var(--bad)', fontWeight: 500 }}>
          {state.formError}
        </div>
      )}

      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Creating…' : 'Create club'}
      </button>
    </form>
  );
}
