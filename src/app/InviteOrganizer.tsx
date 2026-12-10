'use client';

import { useActionState, useState } from 'react';
import { createInvite, type CreateInviteState } from './invite/actions.ts';
import { formatDay } from '../lib/format.ts';

export function InviteOrganizer({ clubName }: { clubName: string }) {
  const [state, action, pending] = useActionState<CreateInviteState>(createInvite, {});
  const [copied, setCopied] = useState(false);
  const link = state.token ? `${window.location.origin}/invite/${state.token}` : null;

  async function share() {
    if (!link) return;
    const text = `Join ${clubName} as an organizer on Club Ledger`;
    if (navigator.share) {
      try {
        await navigator.share({ title: text, url: link });
        return;
      } catch {
        // Cancelled or unsupported: fall back to copying.
      }
    }
    await navigator.clipboard.writeText(link);
    setCopied(true);
  }

  if (link) {
    return (
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>Send this link to the other organizer</div>
        <div className="input-wrap">
          <input readOnly value={link} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} style={{ fontSize: 13 }} />
        </div>
        <div className="small">
          Works once, until {formatDay(state.expiresAt!)}. They sign in with Google and pick the name players transfer to.
        </div>
        <button type="button" className="btn btn-primary btn-small" onClick={share}>
          {copied ? 'Copied' : 'Share link'}
        </button>
      </div>
    );
  }

  return (
    <form action={action} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {state.error && (
        <div className="notice notice-bad" role="alert">
          {state.error}
        </div>
      )}
      <button type="submit" className="btn btn-outline btn-small" disabled={pending}>
        {pending ? 'Making link…' : '+ Invite organizer'}
      </button>
    </form>
  );
}
