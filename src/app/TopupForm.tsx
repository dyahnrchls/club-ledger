'use client';

import { useState } from 'react';
import { parseRupiah } from '../lib/clubForm.ts';
import { WEEK_SHORTCUTS } from '../lib/deposit.ts';
import { formatK, formatRupiah } from '../lib/format.ts';
import type { HolderRef } from '../lib/sort.ts';

interface Props {
  name: string;
  /** The player's price, for the 2 / 4 / 8 weeks shortcuts. */
  price: number;
  /** Deposit balance now, for the before → after line. */
  balance: number;
  holders: HolderRef[];
  defaultHolderId?: string | null;
  hint: string;
  pending: boolean;
  onCancel: () => void;
  onSubmit: (input: { amount: string; holderId: string }) => void;
}

/** "+ Top up": an amount (or a number of weeks) and who received it. Used on the player page and the Sort screen. */
export function TopupForm({ name, price, balance, holders, defaultHolderId, hint, pending, onCancel, onSubmit }: Props) {
  const [amount, setAmount] = useState('');
  const [holderId, setHolderId] = useState(defaultHolderId ?? holders[0]?.id ?? '');
  const value = parseRupiah(amount);

  return (
    <form
      className="form"
      style={{ gap: 12 }}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ amount, holderId });
      }}
    >
      <div>
        <div className="display h-section">Top up {name}’s deposit</div>
        <div className="small">{hint}</div>
      </div>

      <div className="field">
        <label htmlFor="t-amount">Amount</label>
        <div className="input-wrap">
          <span className="prefix" aria-hidden="true">
            Rp
          </span>
          <input id="t-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" autoFocus />
        </div>
        {price > 0 && (
          <div className="choices" role="group" aria-label="Weeks in advance" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            {WEEK_SHORTCUTS.map((weeks) => (
              <button
                key={weeks}
                type="button"
                className="choice"
                aria-pressed={value === weeks * price}
                onClick={() => setAmount(String(weeks * price))}
              >
                {weeks} weeks · {formatK(weeks * price)}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="field">
        <div style={{ fontSize: 14, fontWeight: 600 }} id="t-holder-label">
          Received by
        </div>
        <div className="choices" role="group" aria-labelledby="t-holder-label">
          {holders.map((h) => (
            <button key={h.id} type="button" className="choice" aria-pressed={holderId === h.id} onClick={() => setHolderId(h.id)}>
              {h.name}
            </button>
          ))}
        </div>
      </div>

      {value !== null && value > 0 && (
        <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, background: '#f4f2ed' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <span>Deposit</span>
            <b>
              {formatRupiah(balance)} → {formatRupiah(balance + value)}
            </b>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <span>Club balance</span>
            <b>+{formatRupiah(value)} today</b>
          </div>
          <div className="small">Counted once now. The weeks they play later don’t add money again.</div>
        </div>
      )}

      <div className="grid-2">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary btn-small" disabled={pending || !holderId}>
          Save top-up
        </button>
      </div>
    </form>
  );
}
