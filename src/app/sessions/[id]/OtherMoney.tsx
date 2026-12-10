'use client';

import Link from 'next/link';
import { useState } from 'react';
import { addOtherMoney, deleteOtherMoney, type ActionResult } from './actions.ts';
import { formatK, formatRupiah } from '../../../lib/format.ts';
import { parseRupiah } from '../../../lib/clubForm.ts';
import { normalize } from '../../../match.ts';
import type { HolderRef } from '../../../lib/sort.ts';
import type { RosterPlayer } from './SortBoard.tsx';

export interface OtherRow {
  id: string;
  kind: 'DEPOSIT' | 'CHIP_IN' | 'OTHER';
  amount: number;
  note: string;
  holderId: string;
  playerId: string | null;
  /** Deposit: the player; chip in: the organizer. */
  who: string | null;
  weeks: number | null;
}

type Run = (work: () => Promise<ActionResult>, after?: (r: ActionResult) => void) => void;
type Kind = OtherRow['kind'];

const signed = (n: number) => `${n < 0 ? '−' : '+'}${formatK(Math.abs(n))}`;

/** Deposits, chip-ins and anything else: counted once, as income of this session. */
export function OtherMoney({
  sessionId,
  rows,
  holders,
  roster,
  editable,
  run,
  pending,
}: {
  sessionId: string;
  rows: OtherRow[];
  holders: HolderRef[];
  roster: RosterPlayer[];
  editable: boolean;
  run: Run;
  pending: boolean;
}) {
  const [adding, setAdding] = useState<Kind | null>(null);
  const holderName = new Map(holders.map((h) => [h.id, h.name]));
  const total = rows.reduce((s, r) => s + r.amount, 0);
  if (!editable && rows.length === 0) return null;

  return (
    <section className="group" aria-label="Other money">
      <div className="group-head">
        <div style={{ flexGrow: 1 }}>
          <h2 className="display" style={{ fontSize: 16, margin: 0 }}>
            Other money
          </h2>
          <div className="small">Counted once, on the day it’s paid</div>
        </div>
        {rows.length > 0 && <div style={{ fontSize: 15, fontWeight: 700, color: total < 0 ? 'var(--bad)' : 'var(--good)' }}>{signed(total)}</div>}
      </div>
      {rows.map((r) => (
        <div key={r.id} className="group-row" style={{ cursor: 'default', minHeight: 56 }}>
          <span style={{ flexGrow: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontWeight: 600 }}>
              {r.kind === 'DEPOSIT' ? (
                <>
                  Deposit ·{' '}
                  {r.playerId ? (
                    <Link href={`/players/${r.playerId}`} style={{ color: 'var(--ink)' }}>
                      {r.who}
                    </Link>
                  ) : (
                    r.who
                  )}
                </>
              ) : r.kind === 'CHIP_IN' ? (
                `Chip in · ${r.who ?? ''}`
              ) : (
                r.note
              )}
            </span>
            <span className="small">
              {[r.kind === 'DEPOSIT' && r.weeks ? `${r.weeks} week${r.weeks === 1 ? '' : 's'}` : null, `paid to ${holderName.get(r.holderId) ?? 'an account'}`]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
          <span style={{ fontWeight: 700, color: r.amount < 0 ? 'var(--bad)' : undefined }}>{signed(r.amount)}</span>
          {editable && (
            <button type="button" className="icon-btn" aria-label={`Remove ${r.kind === 'OTHER' ? r.note : `${r.who}’s ${r.kind === 'DEPOSIT' ? 'deposit' : 'chip in'}`}`} disabled={pending} onClick={() => run(() => deleteOtherMoney(sessionId, r.id))}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          )}
        </div>
      ))}

      {editable &&
        (adding ? (
          <OtherForm
            kind={adding}
            holders={holders}
            roster={roster}
            pending={pending}
            onCancel={() => setAdding(null)}
            onSubmit={(input) => run(() => addOtherMoney(sessionId, input), (r) => !r.error && setAdding(null))}
          />
        ) : (
          <div style={{ padding: '6px 2px 2px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="tools" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
              <button type="button" className="tool" onClick={() => setAdding('DEPOSIT')}>
                + Deposit
              </button>
              <button type="button" className="tool" onClick={() => setAdding('CHIP_IN')}>
                + Chip in
              </button>
              <button type="button" className="tool" onClick={() => setAdding('OTHER')}>
                + Other
              </button>
            </div>
          </div>
        ))}
    </section>
  );
}

function OtherForm({
  kind,
  holders,
  roster,
  pending,
  onCancel,
  onSubmit,
}: {
  kind: Kind;
  holders: HolderRef[];
  roster: RosterPlayer[];
  pending: boolean;
  onCancel: () => void;
  onSubmit: (input: { kind: Kind; amount: string; holderId: string; playerId?: string; weeks?: string; note?: string }) => void;
}) {
  const organizers = holders.filter((h) => h.kind !== 'CASH');
  const [holderId, setHolderId] = useState((kind === 'CHIP_IN' ? organizers[0] : holders[0])?.id ?? '');
  const [amount, setAmount] = useState('');
  const [weeks, setWeeks] = useState('');
  const [note, setNote] = useState('');
  const [query, setQuery] = useState('');
  const [player, setPlayer] = useState<RosterPlayer | null>(null);
  const q = normalize(query);
  const hits = q && !player ? roster.filter((p) => [p.name, ...p.aliases].some((n) => normalize(n).includes(q))).slice(0, 5) : [];

  return (
    <form
      className="expense-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ kind, amount, holderId, playerId: player?.id, weeks, note });
      }}
    >
      <div className="display" style={{ fontSize: 15 }}>
        {kind === 'DEPOSIT' ? 'Deposit' : kind === 'CHIP_IN' ? 'Chip in' : 'Other money'}
      </div>
      {kind === 'DEPOSIT' && (
        <div className="field">
          <label htmlFor="o-who">Who paid</label>
          {player ? (
            <div className="input-wrap" style={{ justifyContent: 'space-between' }}>
              <span style={{ fontWeight: 600 }}>{player.name}</span>
              <button type="button" className="btn btn-ghost" style={{ height: 36 }} onClick={() => setPlayer(null)}>
                Change
              </button>
            </div>
          ) : (
            <div className="input-wrap">
              <input id="o-who" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a player" autoComplete="off" autoFocus />
            </div>
          )}
          {hits.length > 0 && (
            <ul className="suggest">
              {hits.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setPlayer(p);
                      setQuery('');
                    }}
                  >
                    {p.name} · {formatK(p.price)} a week
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {kind === 'OTHER' && (
        <div className="field">
          <label htmlFor="o-note">What was it</label>
          <div className="input-wrap">
            <input id="o-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Sponsor, ball money…" autoComplete="off" autoFocus />
          </div>
        </div>
      )}
      <div className="grid-2">
        <div className="field">
          <label htmlFor="o-amount">Amount</label>
          <div className="input-wrap">
            <span className="prefix" aria-hidden="true">
              Rp
            </span>
            <input id="o-amount" inputMode={kind === 'OTHER' ? 'text' : 'numeric'} value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" autoFocus={kind === 'CHIP_IN'} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="o-holder">{kind === 'CHIP_IN' ? 'Who' : 'Received by'}</label>
          <div className="input-wrap">
            <select id="o-holder" value={holderId} onChange={(e) => setHolderId(e.target.value)}>
              {(kind === 'CHIP_IN' ? organizers : holders).map((h) => (
                <option key={h.id} value={h.id}>
                  {kind === 'CHIP_IN' ? h.name.replace(/\s*·\s*transfer$/i, '') : h.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
      {kind === 'DEPOSIT' && (
        <div className="field">
          <label htmlFor="o-weeks">Weeks (optional)</label>
          <div className="hint">
            {player && amount
              ? `Leave empty to count it from the price: ${formatK(player.price)} a week.`
              : 'Leave empty to count it from their price.'}{' '}
            If they’re in Not sorted today, they move to Paid by deposit.
          </div>
          <div className="input-wrap">
            <input id="o-weeks" inputMode="numeric" value={weeks} onChange={(e) => setWeeks(e.target.value)} autoComplete="off" />
          </div>
        </div>
      )}
      {kind === 'CHIP_IN' && <div className="small">Organizers pay the member price for themselves as usual; this is extra, on top.</div>}
      {kind === 'OTHER' && <div className="small">Money out of this session? Start the amount with a minus, like −10000.</div>}
      <div className="grid-2">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary btn-small" disabled={pending || (kind === 'DEPOSIT' && !player)}>
          Add {amount ? formatRupiahSafe(amount) : ''}
        </button>
      </div>
    </form>
  );
}

/** The amount as typed, shown on the button once it reads as rupiah ("20k" → Rp 20.000). */
function formatRupiahSafe(raw: string): string {
  const text = raw.trim().replace(/^[−–]/, '-');
  const n = parseRupiah(text.replace(/^-\s*/, ''));
  return n ? formatRupiah(text.startsWith('-') ? -n : n) : '';
}
