'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { undoChange } from './undoActions.ts';

/** How long the bar stays. Undo itself still works for a few minutes (see UNDO_WINDOW_MS). */
export const UNDO_SHOW_MS = 5_000;

export interface Undoable {
  auditId: string;
  summary: string;
}

/**
 * The bar after a change: "Removed Nabila · Undo", gone after ~5 s. No pop-ups anywhere:
 * changes happen straight away and this is the way back.
 */
export function UndoBar({ change, onClose, goToSession }: { change: Undoable | null; onClose: () => void; goToSession?: boolean }) {
  const router = useRouter();
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    setMessage(null);
    if (!change) return;
    const timer = setTimeout(onClose, UNDO_SHOW_MS);
    return () => clearTimeout(timer);
  }, [change, onClose]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => {
      setMessage(null);
      onClose();
    }, 3_000);
    return () => clearTimeout(timer);
  }, [message, onClose]);

  if (!change && !message) return null;
  return (
    <div className="undo-bar" role="status" aria-live="polite">
      {message ? (
        <span style={{ color: message.bad ? '#fca5a5' : undefined }}>{message.text}</span>
      ) : (
        <>
          <span className="undo-text">{change!.summary}</span>
          <button
            type="button"
            className="undo-btn"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await undoChange(change!.auditId);
                if (result.error) setMessage({ text: result.error, bad: true });
                else {
                  setMessage({ text: result.summary ?? 'Undone' });
                  if (goToSession && result.sessionId) router.push(`/sessions/${result.sessionId}`);
                  else router.refresh();
                }
              })
            }
          >
            Undo
          </button>
          {!pending && <span className="undo-timer" style={{ animationDuration: `${UNDO_SHOW_MS}ms` }} aria-hidden="true" />}
        </>
      )}
    </div>
  );
}
