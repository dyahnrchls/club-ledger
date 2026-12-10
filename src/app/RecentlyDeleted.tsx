'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { restoreSession } from './sessions/[id]/actions.ts';
import { formatDay } from '../lib/format.ts';

export interface DeletedSession {
  id: string;
  date: string;
  players: number;
  /** Days left before it is removed for good. */
  daysLeft: number;
}

/** Sessions deleted in the last 30 days, each with Restore. */
export function RecentlyDeleted({ sessions }: { sessions: DeletedSession[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (sessions.length === 0) return null;
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-label="Recently deleted">
      <div>
        <h2 className="display h-section">Recently deleted</h2>
        <div className="small">Kept for 30 days, then removed for good</div>
      </div>
      <ul className="list card">
        {sessions.map((s) => (
          <li key={s.id} className="list-row">
            <div>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{formatDay(s.date)}</div>
              <div className="small">
                {s.players} players · {s.daysLeft} day{s.daysLeft === 1 ? '' : 's'} left
              </div>
            </div>
            <button
              type="button"
              className="btn-head"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const r = await restoreSession(s.id);
                  if (r.error) setError(r.error);
                  else router.push(`/sessions/${s.id}`);
                })
              }
            >
              Restore
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <div className="notice notice-bad" role="alert">
          {error}
        </div>
      )}
    </section>
  );
}
