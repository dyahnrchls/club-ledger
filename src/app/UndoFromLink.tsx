'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { UndoBar, type Undoable } from './UndoBar.tsx';

/** The Undo bar for a change made on the page before (e.g. a session deleted, then back on Home). */
export function UndoFromLink({ auditId, summary, at, path = '/' }: { auditId: string; summary: string; at: number; path?: string }) {
  const router = useRouter();
  const [change, setChange] = useState<Undoable | null>(null);
  // Checked in the browser only: an old link (refresh, back button) shows nothing.
  useEffect(() => {
    if (Date.now() - at < 15_000) setChange({ auditId, summary });
  }, [auditId, summary, at]);
  const close = useCallback(() => {
    setChange(null);
    router.replace(path, { scroll: false });
  }, [router, path]);
  return <UndoBar change={change} onClose={close} goToSession />;
}
