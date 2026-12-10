'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { removeMoneyOut, saveMoneyOut } from './actions.ts';
import { parseRupiah } from '../../lib/clubForm.ts';
import { formatRupiah } from '../../lib/format.ts';
import type { ActionResult } from '../../lib/actor.ts';

export interface MoneyOutValues {
  id: string;
  amount: number;
  note: string;
  date: string;
}

/**
 * Add or edit money out: amount, what for (past entries to tap), the day, and what it does to the
 * club balance. Saving or deleting goes back to the list with the Undo bar.
 */
export function MoneyOutForm({
  editing,
  balance,
  suggestions,
  today,
}: {
  editing: MoneyOutValues | null;
  /** The club balance now (with this entry already taken off, when editing). */
  balance: number;
  suggestions: string[];
  today: string;
}) {
  const router = useRouter();
  const [amount, setAmount] = useState(editing ? String(editing.amount) : '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [date, setDate] = useState(editing?.date ?? today);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const value = parseRupiah(amount) ?? 0;
  const before = balance + (editing?.amount ?? 0);
  const after = before - value;
  const backWithUndo = (r: ActionResult) => {
    if (r.error) return setError(r.error);
    router.push(`/money-out?undo=${encodeURIComponent(r.auditId!)}&msg=${encodeURIComponent(r.summary!)}&t=${Date.now()}`);
  };

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => backWithUndo(await saveMoneyOut(editing?.id ?? null, { amount, note, date })));
      }}
    >
      <div className="fieldset">
        <div className="field">
          <label htmlFor="mo-amount">Amount</label>
          <div className="input-wrap">
            <span className="prefix" aria-hidden="true">
              Rp
            </span>
            <input id="mo-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" autoFocus={!editing} required />
          </div>
        </div>
        <div className="field">
          <label htmlFor="mo-note">What for</label>
          <div className="input-wrap">
            <input id="mo-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Cicil Uang Rumah, Kulkas…" autoComplete="off" maxLength={80} required />
          </div>
          {suggestions.length > 0 && (
            <div className="suggest-chips" aria-label="Used before">
              {suggestions.map((s) => (
                <button key={s} type="button" className="suggest-chip" aria-pressed={note === s} onClick={() => setNote(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="field">
          <label htmlFor="mo-date">Date</label>
          <div className="input-wrap">
            <input id="mo-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required />
          </div>
        </div>
      </div>

      <div className="balance-change" aria-live="polite">
        <span className="small" style={{ fontWeight: 600 }}>
          Club balance
        </span>
        <span style={{ fontWeight: 700 }}>
          {formatRupiah(before)} → <span style={{ color: after < 0 ? 'var(--bad)' : undefined }}>{formatRupiah(after)}</span>
        </span>
      </div>

      {error && (
        <div className="notice notice-bad" role="alert">
          {error}
        </div>
      )}

      <button type="submit" className="btn btn-primary" disabled={pending}>
        {editing ? 'Save changes' : 'Save money out'}
      </button>
      {editing && (
        <button
          type="button"
          className="btn btn-danger"
          disabled={pending}
          onClick={() => startTransition(async () => backWithUndo(await removeMoneyOut(editing.id)))}
        >
          Delete
        </button>
      )}
    </form>
  );
}
