'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { correctDeposit, topUpDeposit } from '../actions.ts';
import { TopupForm } from '../../TopupForm.tsx';
import type { DepositLine } from '../../../lib/deposit.ts';
import { formatDay, formatK, formatRupiah } from '../../../lib/format.ts';
import type { HolderRef } from '../../../lib/sort.ts';
import { sessionsLeft } from '../../../money.ts';

interface Props {
  playerId: string;
  name: string;
  price: number;
  balance: number;
  lines: DepositLine[];
  holders: HolderRef[];
  /** The account they usually pay, picked first in "Received by". */
  usualHolderId: string | null;
}

const signed = (n: number) => `${n < 0 ? '−' : '+'}${formatK(Math.abs(n))}`;

export function DepositSection({ playerId, name, price, balance, lines, holders, usualHolderId }: Props) {
  const [panel, setPanel] = useState<'topup' | 'correct' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [target, setTarget] = useState('');
  const [note, setNote] = useState('');
  const holderName = new Map(holders.map((h) => [h.id, h.name]));
  const left = sessionsLeft(balance, price);

  const open = (p: 'topup' | 'correct') => {
    setPanel(panel === p ? null : p);
    setError(null);
    setTarget(p === 'correct' ? String(balance) : '');
    setNote('');
  };
  const run = (work: () => Promise<{ error?: string }>) => {
    setError(null);
    startTransition(async () => {
      const r = await work();
      if (r.error) setError(r.error);
      else setPanel(null);
    });
  };

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-label="Deposit">
      <div className="card-dark" style={{ gap: 6 }}>
        <div className="label" style={{ fontSize: 13 }}>
          Deposit left
        </div>
        <div className="display" style={{ fontSize: 30, color: balance < 0 ? '#fca5a5' : undefined }}>
          {formatRupiah(balance)}
        </div>
        <div style={{ fontSize: 13, color: balance < 0 ? '#fca5a5' : 'var(--good-on-dark)' }}>
          {balance < 0
            ? `Owes the club ${formatRupiah(-balance)}`
            : `Enough for ${left} more session${left === 1 ? '' : 's'} at ${formatK(price)}`}
        </div>
        <div style={{ fontSize: 12, color: 'var(--faint-on-dark)', lineHeight: 1.45 }}>
          Used by itself when {name} is in a session and it covers the fee. If it doesn’t, they start unsorted.
        </div>
      </div>

      <div className="grid-2">
        <button type="button" className="btn btn-primary btn-small" aria-expanded={panel === 'topup'} onClick={() => open('topup')}>
          + Top up
        </button>
        <button type="button" className="btn btn-outline" aria-expanded={panel === 'correct'} onClick={() => open('correct')}>
          Correct balance
        </button>
      </div>

      {panel === 'topup' && (
        <div className="card">
          <TopupForm
            name={name}
            price={price}
            balance={balance}
            holders={holders}
            defaultHolderId={usualHolderId}
            hint="Money paid in advance for the coming weeks."
            pending={pending}
            onCancel={() => setPanel(null)}
            onSubmit={(input) => run(() => topUpDeposit(playerId, input))}
          />
        </div>
      )}

      {panel === 'correct' && (
        <form
          className="card form"
          style={{ gap: 12 }}
          onSubmit={(e) => {
            e.preventDefault();
            run(() => correctDeposit(playerId, { balance: target, note, expected: balance }));
          }}
        >
          <div className="small">
            Adds one logged line to the history. Old sessions and the club’s balance stay as they are.
          </div>
          <div className="field">
            <label htmlFor="d-target">Right balance</label>
            <div className="input-wrap">
              <span className="prefix" aria-hidden="true">
                Rp
              </span>
              <input id="d-target" inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value)} autoComplete="off" autoFocus />
            </div>
          </div>
          <div className="field">
            <label htmlFor="d-note">Why (optional)</label>
            <div className="input-wrap">
              <input id="d-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Checked with them" autoComplete="off" maxLength={200} />
            </div>
          </div>
          <div className="grid-2">
            <button type="button" className="btn btn-ghost" onClick={() => setPanel(null)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-small" disabled={pending}>
              Save correction
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="notice notice-bad" role="alert">
          {error}
        </div>
      )}

      {lines.some((l) => l.kind !== 'correction' && l.imported) && (
        <div className="notice">
          <b>Some lines were imported from the old notes.</b> Check the balance with {name} once. If it’s off, use Correct balance.
        </div>
      )}

      {lines.length > 0 && (
        <>
          <h2 className="display h-section">Deposit history</h2>
          <ul className="list card">
            {lines.map((l) => (
              <li key={l.id}>
                <Row line={l} holderName={holderName} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Row({ line: l, holderName }: { line: DepositLine; holderName: Map<string, string> }) {
  const imported = l.kind !== 'correction' && l.imported ? ' · imported' : '';
  const [what, sub] =
    l.kind === 'topup'
      ? [`Top up · paid to ${holderName.get(l.holderId) ?? 'unknown'}`, `${formatDay(l.date)}${imported}`]
      : l.kind === 'use'
        ? [`Used · ${formatDay(l.date)}${l.noShow ? ' (didn’t come)' : ''}`, `${l.noShow ? 'Money stays with the club' : 'Session'}${imported}`]
        : [`Balance corrected`, `${formatDay(l.date)} · ${l.by}${l.note ? ` · ${l.note}` : ''}`];
  const body = (
    <>
      <span>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{what}</div>
        <div className="small">{sub}</div>
      </span>
      <span style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: l.amount > 0 ? 'var(--good)' : undefined }}>{signed(l.amount)}</div>
        <div className="small">{formatK(l.balance)} left</div>
      </span>
    </>
  );
  return l.kind === 'use' ? (
    <Link href={`/sessions/${l.sessionId}`} className="list-row list-link">
      {body}
    </Link>
  ) : (
    <div className="list-row">{body}</div>
  );
}
