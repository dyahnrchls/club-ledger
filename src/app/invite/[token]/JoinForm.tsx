'use client';

import { useActionState } from 'react';
import { acceptInvite, type AcceptInviteState } from '../actions.ts';

export function JoinForm({ token, defaultName }: { token: string; defaultName: string }) {
  const [state, action, pending] = useActionState<AcceptInviteState, FormData>(acceptInvite, {});
  const error = state.error;

  return (
    <form action={action} className="form" noValidate>
      <input type="hidden" name="token" value={token} />
      <div className="field">
        <label htmlFor="f-holderName">Your name on payments</label>
        <div className="hint" id="f-holderName-hint">
          Players who transfer to you are sorted under this name.
        </div>
        <div className="input-wrap" data-invalid={error ? 'true' : undefined}>
          <input
            id="f-holderName"
            name="holderName"
            defaultValue={state.holderName ?? defaultName}
            autoComplete="given-name"
            aria-invalid={error ? true : undefined}
            aria-describedby={['f-holderName-hint', error && 'f-holderName-error'].filter(Boolean).join(' ')}
            required
          />
        </div>
        {error && (
          <div className="error" id="f-holderName-error">
            {error}
          </div>
        )}
      </div>

      {state.formError && (
        <div className="notice notice-bad" role="alert">
          {state.formError}
        </div>
      )}

      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Joining…' : 'Join as organizer'}
      </button>
    </form>
  );
}
