'use client';

import { useCallback, useState, useTransition } from 'react';
import { changePlayerType } from '../actions.ts';
import { formatK } from '../../../lib/format.ts';
import { UndoBar, type Undoable } from '../../UndoBar.tsx';

/**
 * The Member/Reclub tag is a button: it opens a switch between the club's two prices.
 * With an own price the tag says so ("Own price · 25k"); Change price sets or clears it.
 */
export function PriceTag({
  player,
  prices,
}: {
  player: { id: string; type: 'MEMBER' | 'RECLUB'; priceOverride: number | null };
  prices: { MEMBER: number; RECLUB: number };
}) {
  const [open, setOpen] = useState(false);
  const [change, setChange] = useState<Undoable | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const close = useCallback(() => setChange(null), []);
  const label =
    player.priceOverride !== null ? `Own price · ${formatK(player.priceOverride)}` : `${player.type === 'MEMBER' ? 'Member' : 'Reclub'} · ${formatK(prices[player.type])}`;

  const pick = (type: 'MEMBER' | 'RECLUB') => {
    if (type === player.type) return;
    setError(null);
    startTransition(async () => {
      const r = await changePlayerType(player.id, type);
      if (r.error) setError(r.error);
      else setChange({ auditId: r.auditId!, summary: r.summary! });
    });
  };

  return (
    <>
      <button
        type="button"
        className={`tag tag-button ${player.type === 'MEMBER' && player.priceOverride === null ? 'tag-member' : 'tag-outline'}`}
        aria-expanded={open}
        aria-label={`${label}. Change Member or Reclub`}
        onClick={() => setOpen(!open)}
      >
        {label} ▾
      </button>
      {open && (
        <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8, flexBasis: '100%', marginTop: 6 }}>
          <div className="segmented" role="group" aria-label="Member or Reclub">
            {(['MEMBER', 'RECLUB'] as const).map((t) => (
              <button key={t} type="button" aria-pressed={player.type === t} disabled={pending} onClick={() => pick(t)}>
                {t === 'MEMBER' ? 'Member' : 'Reclub'} · {formatK(prices[t])}
              </button>
            ))}
          </div>
          <div className="small">
            Applies from the next session. Past sessions keep the price they were charged. For any other amount, use Change price.
          </div>
          {error && (
            <div className="notice notice-bad" role="alert">
              {error}
            </div>
          )}
        </div>
      )}
      <UndoBar change={change} onClose={close} />
    </>
  );
}
