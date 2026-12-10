'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { deleteSession } from './actions.ts';

/** No "Are you sure?": deletes straight away, and Home shows the Undo bar. Restorable for 30 days. */
export function DeleteSession({ sessionId }: { sessionId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <button
        type="button"
        className="btn btn-danger"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const r = await deleteSession(sessionId);
            if (r.error) setError(r.error);
            else router.push(`/?undo=${encodeURIComponent(r.auditId!)}&msg=${encodeURIComponent(r.summary!)}&t=${Date.now()}`);
          })
        }
      >
        Delete session
      </button>
      <div className="small" style={{ textAlign: 'center' }}>
        You can undo it, or restore it from All sessions for 30 days.
      </div>
      {error && (
        <div className="notice notice-bad" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
