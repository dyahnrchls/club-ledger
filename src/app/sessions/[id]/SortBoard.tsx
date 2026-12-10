'use client';

import { useOptimistic, useState, useTransition, type FormEvent } from 'react';
import { addExpense, addTopup, deleteExpense, deleteTopup, moveEntries, setSessionStatus } from './actions.ts';
import { formatK, formatRupiah } from '../../../lib/format.ts';
import {
  applyMove,
  canMarkPaidNoShow,
  groupEntries,
  isPaid,
  toMoneySession,
  type HolderRef,
  type MoveTarget,
  type SortEntry,
} from '../../../lib/sort.ts';
import { summarizeSession } from '../../../money.ts';
import { DEPOSITS_ENABLED } from '../../../lib/features.ts';

export interface ExpenseRow {
  id: string;
  category: string;
  amount: number;
  holderId: string;
}

export interface TopupRow {
  id: string;
  playerId: string;
  name: string;
  amount: number;
  holderId: string;
}

interface Props {
  sessionId: string;
  date: string;
  status: 'OPEN' | 'CLOSED';
  holders: HolderRef[];
  entries: SortEntry[];
  expenses: ExpenseRow[];
  topups: TopupRow[];
  /** Each player's deposit balance as saved (this session's deposit payments and top-ups included). */
  deposits: Record<string, number>;
  /** Other money in (+) or out (−): chip-ins, subsidies, differences to old notes. */
  adjustments: { id: string; amount: number; note: string; holderId: string }[];
  gorCost: number;
}

/** "Andi · transfer" → "Andi" for the small move buttons. */
const shortName = (h: HolderRef) => h.name.replace(/\s*·\s*transfer$/i, '');

export function SortBoard({ sessionId, date, status, holders, entries, expenses, topups, deposits, adjustments, gorCost }: Props) {
  const [optimistic, applyOptimistic] = useOptimistic(entries, (state: SortEntry[], move: { ids: string[]; target: MoveTarget }) =>
    applyMove(state, move.ids, move.target),
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [topupFor, setTopupFor] = useState<SortEntry | null>(null);

  // Deposit balance as it will be once the moves in flight are saved.
  const saved = new Map(entries.map((e) => [e.id, e]));
  const depositOf = (e: SortEntry) => {
    const before = saved.get(e.id);
    return (deposits[e.playerId] ?? 0) + (before?.paidByDeposit ? before.amount : 0) - (e.paidByDeposit ? e.amount : 0);
  };
  const topupTotal = topups.reduce((sum, t) => sum + t.amount, 0);

  const groups = groupEntries(optimistic, holders);
  const summary = summarizeSession(toMoneySession(sessionId, date, optimistic, expenses, null, adjustments));
  const holderName = new Map(holders.map((h) => [h.id, h.name]));
  const isSelected = (id: string) => selected.includes(id);
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const run = (work: () => Promise<{ error?: string }>) => {
    setError(null);
    startTransition(async () => {
      const result = await work();
      if (result.error) setError(result.error);
    });
  };

  const move = (target: MoveTarget) => {
    const ids = selected;
    setSelected([]);
    run(async () => {
      applyOptimistic({ ids, target });
      return moveEntries(sessionId, ids, target);
    });
  };

  const chosen = optimistic.filter((e) => isSelected(e.id));
  const anyNotUnsorted = chosen.some((e) => isPaid(e) || e.noShow);
  const unsortedCount = groups.unsorted.length;

  return (
    <>
      <section className="card-dark" aria-label="Session totals">
        <div className="totals">
          <Total label="Collected" value={formatRupiah(summary.collected)} />
          <Total
            label={summary.adjustments ? 'Expenses & other' : 'Expenses'}
            value={`${summary.adjustments - summary.expenses < 0 ? '−' : '+'}${formatRupiah(Math.abs(summary.adjustments - summary.expenses))}`}
          />
          <Total label="Net" value={formatRupiah(summary.net)} strong good={summary.net >= 0} />
        </div>
        {(summary.depositUsed > 0 || topupTotal > 0) && (
          <div style={{ fontSize: 12, color: 'var(--faint-on-dark)' }}>
            {[
              summary.depositUsed > 0 && `${formatRupiah(summary.depositUsed)} paid from deposits`,
              topupTotal > 0 && `${formatRupiah(topupTotal)} deposit top-ups received`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        )}
      </section>

      {status === 'CLOSED' && (
        <div className="notice notice-good">Closed. You can still fix mistakes here; every change is logged.</div>
      )}

      <section className="sort-card" data-done={unsortedCount === 0 ? 'true' : undefined} aria-label="Not sorted yet">
        <div className="sort-head">
          <h2 className="display h-section">{unsortedCount === 0 ? 'Everyone is sorted' : `Not sorted yet · ${unsortedCount}`}</h2>
          {unsortedCount > 0 && <div className="small">Tap who paid you</div>}
        </div>
        {unsortedCount > 0 && (
          <div className="chips">
            {groups.unsorted.map((e) => (
              <button
                key={e.id}
                type="button"
                className="chip"
                data-type={e.type}
                aria-pressed={isSelected(e.id)}
                onClick={() => toggle(e.id)}
              >
                {e.name}
                <DepositBadge balance={depositOf(e)} />
              </button>
            ))}
          </div>
        )}
      </section>

      {groups.holders.map(({ holder, entries: rows, total, noShows }) => (
        <Group
          key={holder.id}
          title={holder.name}
          sub={
            rows.length === 0
              ? 'Nobody yet'
              : `${rows.length - noShows} paid${noShows ? ` · ${noShows} didn’t come` : ''}`
          }
          total={formatRupiah(total)}
          rows={rows}
          isSelected={isSelected}
          toggle={toggle}
          depositOf={depositOf}
        />
      ))}

      {groups.deposit.length > 0 && (
        <Group
          title="Paid by deposit"
          sub="Paid in advance"
          total={formatRupiah(groups.deposit.reduce((s, e) => s + e.amount, 0))}
          rows={groups.deposit}
          isSelected={isSelected}
          toggle={toggle}
          depositOf={depositOf}
        />
      )}

      {groups.absent.length > 0 && (
        <Group
          title="Didn’t come"
          sub="Not counted, nothing owed"
          rows={groups.absent}
          isSelected={isSelected}
          toggle={toggle}
          depositOf={depositOf}
          muted
        />
      )}

      {topups.length > 0 && (
        <section className="group" aria-label="Deposit top-ups">
          <div className="group-head">
            <div style={{ flexGrow: 1 }}>
              <h2 className="display" style={{ fontSize: 16, margin: 0 }}>
                Deposit top-ups
              </h2>
              <div className="small">Money paid in advance for later sessions</div>
            </div>
            <div style={{ fontSize: 15, fontWeight: 700 }}>{formatRupiah(topupTotal)}</div>
          </div>
          {topups.map((t) => (
            <div key={t.id} className="group-row" style={{ cursor: 'default' }}>
              <span style={{ flexGrow: 1 }}>
                <span style={{ fontWeight: 600 }}>{t.name}</span>
                <span className="small"> · to {holderName.get(t.holderId) ?? 'unknown'}</span>
              </span>
              <span style={{ fontWeight: 600 }}>+{formatRupiah(t.amount)}</span>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Remove ${t.name}’s top-up`}
                disabled={pending}
                onClick={() => run(() => deleteTopup(sessionId, t.id))}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
          ))}
        </section>
      )}

      {adjustments.length > 0 && (
        <section className="group" aria-label="Other money">
          <div className="group-head">
            <div style={{ flexGrow: 1 }}>
              <h2 className="display" style={{ fontSize: 16, margin: 0 }}>
                Other money
              </h2>
              <div className="small">Added so this week matches the old notes</div>
            </div>
          </div>
          {adjustments.map((a) => (
            <div key={a.id} className="group-row" style={{ cursor: 'default' }}>
              <span style={{ flexGrow: 1 }}>{a.note}</span>
              <span style={{ fontWeight: 600, color: a.amount < 0 ? 'var(--bad)' : 'var(--good)' }}>
                {a.amount < 0 ? '−' : '+'}
                {formatRupiah(Math.abs(a.amount))}
              </span>
            </div>
          ))}
        </section>
      )}

      <Expenses
        sessionId={sessionId}
        expenses={expenses}
        holders={holders}
        holderName={holderName}
        gorCost={gorCost}
        run={run}
        pending={pending}
      />

      {error && (
        <div className="notice notice-bad" role="alert">
          {error}
        </div>
      )}

      <div className="spacer" />

      <div className="footer-bar">
        {topupFor ? (
          <TopupForm
            entry={topupFor}
            holders={holders}
            pending={pending}
            onCancel={() => setTopupFor(null)}
            onSubmit={(input) =>
              run(async () => {
                const result = await addTopup(sessionId, { playerId: topupFor.playerId, ...input });
                if (!result.error) setTopupFor(null);
                return result;
              })
            }
          />
        ) : selected.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} aria-label="Move selected players">
            <div className="small" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>
                {selected.length} selected · move to
              </span>
              <button type="button" className="btn btn-ghost" style={{ height: 32 }} onClick={() => setSelected([])}>
                Clear
              </button>
            </div>
            <div className="move-grid">
              {holders.map((h) => (
                <button key={h.id} type="button" className="move move-dark" onClick={() => move({ kind: 'holder', holderId: h.id })}>
                  {shortName(h)}
                </button>
              ))}
              {DEPOSITS_ENABLED && (
                <button type="button" className="move move-deposit" onClick={() => move({ kind: 'deposit' })}>
                  Deposit
                </button>
              )}
              <button type="button" className="move" onClick={() => move({ kind: 'absent' })}>
                Didn’t come
              </button>
              {anyNotUnsorted && (
                <button type="button" className="move" onClick={() => move({ kind: 'unsorted' })}>
                  Not paid yet
                </button>
              )}
              {canMarkPaidNoShow(optimistic, selected) && (
                <button type="button" className="move" onClick={() => move({ kind: 'paidNoShow' })}>
                  Paid, didn’t come
                </button>
              )}
              {DEPOSITS_ENABLED && chosen.length === 1 && (
                <button
                  type="button"
                  className="move"
                  onClick={() => {
                    setTopupFor(chosen[0]!);
                    setSelected([]);
                  }}
                >
                  Top up deposit
                </button>
              )}
            </div>
          </div>
        ) : status === 'OPEN' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {unsortedCount > 0 && (
              <div className="small" style={{ textAlign: 'center' }}>
                {unsortedCount} still unsorted. Close now and they’ll show as unpaid.
              </div>
            )}
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%' }}
              disabled={pending}
              onClick={() => run(() => setSessionStatus(sessionId, 'CLOSED'))}
            >
              Close session
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-ghost"
            style={{ width: '100%' }}
            disabled={pending}
            onClick={() => run(() => setSessionStatus(sessionId, 'OPEN'))}
          >
            Reopen session
          </button>
        )}
      </div>
    </>
  );
}

function Total({ label, value, strong, good }: { label: string; value: string; strong?: boolean; good?: boolean }) {
  return (
    <div>
      <div className="label" style={{ fontSize: 12 }}>
        {label}
      </div>
      <div
        className={strong ? 'display' : undefined}
        style={{ fontSize: strong ? 20 : 15, fontWeight: 700, color: strong ? (good ? 'var(--good-on-dark)' : '#fca5a5') : undefined }}
      >
        {value}
      </div>
    </div>
  );
}

function DepositBadge({ balance }: { balance: number }) {
  if (!DEPOSITS_ENABLED || balance === 0) return null;
  return (
    <span className="dep-badge" data-negative={balance < 0 ? 'true' : undefined} title="Deposit balance">
      Dep {balance < 0 ? '−' : ''}
      {formatK(Math.abs(balance))}
    </span>
  );
}

function TopupForm({
  entry,
  holders,
  pending,
  onCancel,
  onSubmit,
}: {
  entry: SortEntry;
  holders: HolderRef[];
  pending: boolean;
  onCancel: () => void;
  onSubmit: (input: { amount: string; holderId: string }) => void;
}) {
  const [amount, setAmount] = useState('');
  const [holderId, setHolderId] = useState(entry.holderId ?? holders[0]?.id ?? '');
  return (
    <form
      className="form"
      style={{ gap: 10 }}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ amount, holderId });
      }}
    >
      <div className="display h-section">Top up {entry.name}’s deposit</div>
      <div className="small" style={{ marginTop: -6 }}>
        Only the extra paid in advance. Today’s {formatK(entry.amount)} is sorted as usual.
      </div>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="t-amount">Amount</label>
          <div className="input-wrap">
            <span className="prefix" aria-hidden="true">
              Rp
            </span>
            <input id="t-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" autoFocus />
          </div>
        </div>
        <div className="field">
          <label htmlFor="t-holder">Paid to</label>
          <div className="input-wrap">
            <select id="t-holder" value={holderId} onChange={(e) => setHolderId(e.target.value)}>
              {holders.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
      <div className="grid-2">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary btn-small" disabled={pending}>
          Add top-up
        </button>
      </div>
    </form>
  );
}

function Group({
  title,
  sub,
  total,
  rows,
  isSelected,
  toggle,
  depositOf,
  muted,
}: {
  title: string;
  sub: string;
  total?: string;
  rows: SortEntry[];
  isSelected: (id: string) => boolean;
  toggle: (id: string) => void;
  depositOf: (e: SortEntry) => number;
  muted?: boolean;
}) {
  return (
    <section className="group" data-muted={muted ? 'true' : undefined} aria-label={title}>
      <div className="group-head">
        <div style={{ flexGrow: 1 }}>
          <h2 className="display" style={{ fontSize: 16, margin: 0 }}>
            {title}
          </h2>
          <div className="small">{sub}</div>
        </div>
        {total && <div style={{ fontSize: 15, fontWeight: 700 }}>{total}</div>}
      </div>
      {rows.map((e) => (
        <button key={e.id} type="button" className="group-row" aria-pressed={isSelected(e.id)} onClick={() => toggle(e.id)}>
          <span style={{ flexGrow: 1, textAlign: 'left' }}>
            {e.name}
            <DepositBadge balance={depositOf(e)} />
          </span>
          <Tag entry={e} />
          <span style={{ minWidth: 44, textAlign: 'right', fontWeight: 600 }}>{formatK(e.amount)}</span>
        </button>
      ))}
    </section>
  );
}

function Tag({ entry }: { entry: SortEntry }) {
  if (entry.noShow && isPaid(entry)) return <span className="tag tag-noshow">Paid, no-show</span>;
  if (entry.paidByDeposit) return <span className="tag tag-deposit">Deposit</span>;
  if (entry.type === 'MEMBER') return <span className="tag tag-member">Member</span>;
  return <span className="tag">Reclub</span>;
}

function Expenses({
  sessionId,
  expenses,
  holders,
  holderName,
  gorCost,
  run,
  pending,
}: {
  sessionId: string;
  expenses: ExpenseRow[];
  holders: HolderRef[];
  holderName: Map<string, string>;
  gorCost: number;
  run: (work: () => Promise<{ error?: string }>) => void;
  pending: boolean;
}) {
  const hasGor = expenses.some((x) => x.category.toUpperCase() === 'GOR');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ category: '', amount: '', holderId: holders[0]?.id ?? '' });

  const start = (category = '', amount = '') => {
    setDraft((d) => ({ ...d, category, amount }));
    setOpen(true);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const input = draft;
    run(async () => {
      const result = await addExpense(sessionId, input);
      if (!result.error) setOpen(false);
      return result;
    });
  };

  return (
    <section className="group" aria-label="Expenses">
      <div className="group-head">
        <h2 className="display" style={{ fontSize: 16, margin: 0, flexGrow: 1 }}>
          Expenses
        </h2>
      </div>
      {expenses.map((x) => (
        <div key={x.id} className="group-row" style={{ cursor: 'default' }}>
          <span style={{ flexGrow: 1 }}>
            <span style={{ fontWeight: 600 }}>{x.category}</span>
            <span className="small"> · from {holderName.get(x.holderId) ?? 'unknown'}</span>
          </span>
          <span style={{ fontWeight: 600 }}>−{formatRupiah(x.amount)}</span>
          <button
            type="button"
            className="icon-btn"
            aria-label={`Remove ${x.category}`}
            disabled={pending}
            onClick={() => run(() => deleteExpense(sessionId, x.id))}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      ))}

      {open ? (
        <form onSubmit={submit} className="expense-form">
          <div className="field">
            <label htmlFor="x-category">What for</label>
            <div className="input-wrap">
              <input
                id="x-category"
                value={draft.category}
                onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                placeholder="Photographer"
                autoComplete="off"
              />
            </div>
          </div>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="x-amount">Amount</label>
              <div className="input-wrap">
                <span className="prefix" aria-hidden="true">
                  Rp
                </span>
                <input
                  id="x-amount"
                  inputMode="numeric"
                  value={draft.amount}
                  onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
                  autoComplete="off"
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="x-holder">Paid from</label>
              <div className="input-wrap">
                <select id="x-holder" value={draft.holderId} onChange={(e) => setDraft({ ...draft, holderId: e.target.value })}>
                  {holders.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
          <div className="grid-2">
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-small" disabled={pending}>
              Add expense
            </button>
          </div>
        </form>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '4px 2px 2px' }}>
          {!hasGor && gorCost > 0 && (
            <button type="button" className="dashed" onClick={() => start('GOR', String(gorCost))}>
              + Court cost (GOR) · {formatRupiah(gorCost)}
            </button>
          )}
          <button type="button" className="dashed" onClick={() => start()}>
            + Photographer, subsidy, other
          </button>
        </div>
      )}
    </section>
  );
}
