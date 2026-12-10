'use client';

import { useCallback, useOptimistic, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import {
  addExpense,
  addPlayer,
  addTopup,
  deleteExpense,
  deleteTopup,
  moveEntries,
  pasteAgain,
  removeEntries,
  renamePlayer,
  setSessionStatus,
  type ActionResult,
} from './actions.ts';
import { formatK, formatRupiah } from '../../../lib/format.ts';
import { applyMove, canMarkPaidNoShow, groupEntries, isPaid, toMoneySession, type HolderRef, type MoveTarget, type SortEntry } from '../../../lib/sort.ts';
import { normalize } from '../../../match.ts';
import { summarizeSession } from '../../../money.ts';
import { DEPOSITS_ENABLED } from '../../../lib/features.ts';
import { TopupForm } from '../../TopupForm.tsx';
import { UndoBar, type Undoable } from '../../UndoBar.tsx';

export interface ExpenseRow {
  id: string;
  category: string;
  amount: number;
}

export interface TopupRow {
  id: string;
  playerId: string;
  name: string;
  amount: number;
  holderId: string;
}

export interface RosterPlayer {
  id: string;
  name: string;
  type: 'MEMBER' | 'RECLUB';
  price: number;
  aliases: string[];
}

interface Props {
  sessionId: string;
  date: string;
  status: 'OPEN' | 'CLOSED';
  /** Sorting on: OPEN sessions, or a closed one after "Edit". Off: the read-only summary. */
  editable: boolean;
  holders: HolderRef[];
  entries: SortEntry[];
  expenses: ExpenseRow[];
  topups: TopupRow[];
  deposits: Record<string, number>;
  adjustments: { id: string; amount: number; note: string; holderId: string }[];
  /** The club's weekly fixed cost, e.g. { name: 'GOR', amount: 110000 }. */
  weeklyCost: { name: string; amount: number };
  /** Everyone in the club, for "+ Add player". */
  roster: RosterPlayer[];
  /** Price for a brand-new player (the club's Reclub price). */
  newPlayerPrice: number;
  /** History and Delete, shown above the footer. */
  children?: ReactNode;
}

/** "Andi · transfer" → "Andi" for the small move buttons. */
const shortName = (h: HolderRef) => h.name.replace(/\s*·\s*transfer$/i, '');

type Run = (work: () => Promise<ActionResult>, after?: (r: ActionResult) => void) => void;

export function SortBoard(props: Props) {
  const { sessionId, date, status, editable, holders, entries, expenses, topups, deposits, adjustments, weeklyCost, roster, newPlayerPrice, children } = props;
  const [optimistic, applyOptimistic] = useOptimistic(entries, (state: SortEntry[], move: { ids: string[]; target: MoveTarget }) =>
    applyMove(state, move.ids, move.target),
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [topupFor, setTopupFor] = useState<SortEntry | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [change, setChange] = useState<Undoable | null>(null);
  const closeUndo = useCallback(() => setChange(null), []);

  const saved = new Map(entries.map((e) => [e.id, e]));
  const depositOf = (e: SortEntry) => {
    const before = saved.get(e.id);
    return (deposits[e.playerId] ?? 0) + (before?.paidByDeposit ? before.amount : 0) - (e.paidByDeposit ? e.amount : 0);
  };
  const topupTotal = topups.reduce((sum, t) => sum + t.amount, 0);

  const groups = groupEntries(optimistic, holders);
  const summary = summarizeSession(toMoneySession(sessionId, date, optimistic, expenses.map((x) => ({ ...x, holderId: null })), null, adjustments));
  const holderName = new Map(holders.map((h) => [h.id, h.name]));
  const isSelected = (id: string) => selected.includes(id);
  const toggle = (id: string) => {
    setRenaming(null);
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };

  const run: Run = (work, after) => {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await work();
      if (result.error) setError(result.error);
      else if (result.auditId && result.summary) setChange({ auditId: result.auditId, summary: result.summary });
      after?.(result);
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
  const inSession = new Set(optimistic.map((e) => e.playerId));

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
            {[summary.depositUsed > 0 && `${formatRupiah(summary.depositUsed)} paid from deposits`, topupTotal > 0 && `${formatRupiah(topupTotal)} deposit top-ups received`]
              .filter(Boolean)
              .join(' · ')}
          </div>
        )}
      </section>

      {editable ? (
        <section className="sort-card" data-done={unsortedCount === 0 ? 'true' : undefined} aria-label="Not sorted yet">
          <div className="sort-head">
            <h2 className="display h-section">{unsortedCount === 0 ? 'Everyone is sorted' : `Not sorted yet · ${unsortedCount}`}</h2>
            {unsortedCount > 0 && <div className="small">Tap who paid you</div>}
          </div>
          {unsortedCount > 0 && (
            <div className="chips">
              {groups.unsorted.map((e) => (
                <button key={e.id} type="button" className="chip" data-type={e.type} aria-pressed={isSelected(e.id)} onClick={() => toggle(e.id)}>
                  {e.name}
                  <DepositBadge balance={depositOf(e)} />
                </button>
              ))}
            </div>
          )}
          <ListTools
            sessionId={sessionId}
            roster={roster.filter((p) => !inSession.has(p.id))}
            newPlayerPrice={newPlayerPrice}
            run={run}
            pending={pending}
            setNotice={setNotice}
          />
          {notice && <div className="small" role="status" style={{ fontWeight: 600, color: 'var(--ink)' }}>{notice}</div>}
        </section>
      ) : (
        unsortedCount === 0 ? (
          <div className="notice notice-good">Everyone is sorted.</div>
        ) : (
          <div className="notice">
            {unsortedCount} not paid: {groups.unsorted.map((e) => e.name).join(', ')}
          </div>
        )
      )}

      {groups.holders.map(({ holder, entries: rows, total, noShows }) => (
        <Group
          key={holder.id}
          title={holder.name}
          sub={rows.length === 0 ? 'Nobody' : `${rows.length - noShows} paid${noShows ? ` · ${noShows} didn’t come` : ''}`}
          total={formatRupiah(total)}
          rows={rows}
          editable={editable}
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
          editable={editable}
          isSelected={isSelected}
          toggle={toggle}
          depositOf={depositOf}
        />
      )}

      {groups.absent.length > 0 && (
        <Group title="Didn’t come" sub="Not counted, nothing owed" rows={groups.absent} editable={editable} isSelected={isSelected} toggle={toggle} depositOf={depositOf} muted />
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
              {editable && <RemoveButton label={`Remove ${t.name}’s top-up`} disabled={pending} onClick={() => run(() => deleteTopup(sessionId, t.id))} />}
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

      <Expenses sessionId={sessionId} expenses={expenses} weeklyCost={weeklyCost} editable={editable} run={run} pending={pending} />

      {error && (
        <div className="notice notice-bad" role="alert">
          {error}
        </div>
      )}

      {children}

      <div className="spacer" />

      <UndoBar change={change} onClose={closeUndo} />

      {editable && (
        <div className="footer-bar">
          {topupFor ? (
            <TopupForm
              name={topupFor.name}
              price={topupFor.amount}
              balance={depositOf(topupFor)}
              holders={holders}
              defaultHolderId={topupFor.holderId}
              hint={`Today’s ${formatK(topupFor.amount)} is sorted as usual; this is the extra paid in advance.`}
              pending={pending}
              onCancel={() => setTopupFor(null)}
              onSubmit={(input) =>
                run(
                  () => addTopup(sessionId, { playerId: topupFor.playerId, ...input }),
                  (r) => !r.error && setTopupFor(null),
                )
              }
            />
          ) : renaming && chosen.length === 1 ? (
            <RenameForm
              entry={chosen[0]!}
              pending={pending}
              onCancel={() => setRenaming(null)}
              onSubmit={(name) =>
                run(
                  () => renamePlayer(sessionId, chosen[0]!.playerId, name),
                  (r) => {
                    if (!r.error) {
                      setRenaming(null);
                      setSelected([]);
                    }
                  },
                )
              }
            />
          ) : selected.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} aria-label="Move selected players">
              <div className="small" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{selected.length} selected · move to</span>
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
              <div className="grid-2">
                <button type="button" className="move" disabled={chosen.length !== 1} onClick={() => setRenaming(chosen[0]?.id ?? null)}>
                  Rename
                </button>
                <button
                  type="button"
                  className="move move-danger"
                  onClick={() => {
                    const ids = selected;
                    setSelected([]);
                    run(() => removeEntries(sessionId, ids));
                  }}
                >
                  Remove
                </button>
              </div>
              {chosen.length !== 1 && <div className="small">Select one name to rename it, or any names to remove them.</div>}
            </div>
          ) : status === 'OPEN' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {unsortedCount > 0 && (
                <div className="small" style={{ textAlign: 'center' }}>
                  {unsortedCount} still unsorted. Close now and they’ll show as unpaid.
                </div>
              )}
              <button type="button" className="btn btn-primary" style={{ width: '100%' }} disabled={pending} onClick={() => run(() => setSessionStatus(sessionId, 'CLOSED'))}>
                Close session
              </button>
            </div>
          ) : (
            <div className="small" style={{ textAlign: 'center' }}>
              Tap names to move, rename or remove them. Every change is logged and shows in History.
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** "+ Add player" and "Paste Reclub list again", under Not sorted. */
function ListTools({
  sessionId,
  roster,
  newPlayerPrice,
  run,
  pending,
  setNotice,
}: {
  sessionId: string;
  roster: RosterPlayer[];
  newPlayerPrice: number;
  run: Run;
  pending: boolean;
  setNotice: (text: string | null) => void;
}) {
  const [open, setOpen] = useState<'add' | 'paste' | null>(null);
  const [query, setQuery] = useState('');
  const [text, setText] = useState('');
  const q = normalize(query);
  const hits = q ? roster.filter((p) => [p.name, ...p.aliases].some((n) => normalize(n).includes(q))).slice(0, 6) : [];
  const typed = query.replace(/\s+/g, ' ').trim();
  const exact = roster.some((p) => normalize(p.name) === q);

  const add = (input: { playerId?: string; name?: string }) =>
    run(
      () => addPlayer(sessionId, input),
      (r) => {
        if (!r.error) setQuery('');
      },
    );

  return (
    <>
      <div className="tools">
        <button type="button" className="tool" aria-expanded={open === 'add'} onClick={() => setOpen(open === 'add' ? null : 'add')}>
          + Add player
        </button>
        <button type="button" className="tool" aria-expanded={open === 'paste'} onClick={() => setOpen(open === 'paste' ? null : 'paste')}>
          Paste Reclub list again
        </button>
      </div>

      {open === 'add' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="field">
            <label htmlFor="add-search" className="visually-hidden">
              Search or type a new name
            </label>
            <div className="input-wrap">
              <input id="add-search" type="search" placeholder="Search or type a new name" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" autoFocus />
            </div>
          </div>
          {typed && (
            <ul className="suggest">
              {hits.map((p) => (
                <li key={p.id}>
                  <button type="button" disabled={pending} onClick={() => add({ playerId: p.id })}>
                    {p.name} · {p.type === 'MEMBER' ? 'Member' : 'Reclub'} {formatK(p.price)}
                  </button>
                </li>
              ))}
              {!exact && (
                <li>
                  <button type="button" className="new" disabled={pending} onClick={() => add({ name: typed })}>
                    + Add “{typed}” as new player (Reclub {formatK(newPlayerPrice)})
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>
      )}

      {open === 'paste' && (
        <form
          style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => pasteAgain(sessionId, text),
              (r) => {
                if (!r.error) {
                  setText('');
                  setOpen(null);
                  setNotice(r.summary ?? null);
                }
              },
            );
          }}
        >
          <label htmlFor="repaste" className="small">
            New names go to Not sorted. Anyone already sorted stays. Unsorted names no longer on Reclub are dropped.
          </label>
          <textarea id="repaste" className="paste" style={{ minHeight: 110 }} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the participant list from Reclub" />
          <button type="submit" className="btn btn-primary btn-small" disabled={pending || !text.trim()}>
            Update the list
          </button>
        </form>
      )}
    </>
  );
}

function RenameForm({ entry, pending, onCancel, onSubmit }: { entry: SortEntry; pending: boolean; onCancel: () => void; onSubmit: (name: string) => void }) {
  const [name, setName] = useState(entry.name);
  return (
    <form
      className="form"
      style={{ gap: 10 }}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(name);
      }}
    >
      <div className="field">
        <label htmlFor="rename">New name for {entry.name}</label>
        <div className="hint">Changes it everywhere. “{entry.name}” is remembered, so the next import still matches.</div>
        <div className="input-wrap">
          <input id="rename" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoFocus />
        </div>
      </div>
      <div className="grid-2">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary btn-small" disabled={pending}>
          Save
        </button>
      </div>
    </form>
  );
}

function Total({ label, value, strong, good }: { label: string; value: string; strong?: boolean; good?: boolean }) {
  return (
    <div>
      <div className="label" style={{ fontSize: 12 }}>
        {label}
      </div>
      <div className={strong ? 'display' : undefined} style={{ fontSize: strong ? 20 : 15, fontWeight: 700, color: strong ? (good ? 'var(--good-on-dark)' : '#fca5a5') : undefined }}>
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

const PREVIEW_ROWS = 5;

function Group({
  title,
  sub,
  total,
  rows,
  editable,
  isSelected,
  toggle,
  depositOf,
  muted,
}: {
  title: string;
  sub: string;
  total?: string;
  rows: SortEntry[];
  editable: boolean;
  isSelected: (id: string) => boolean;
  toggle: (id: string) => void;
  depositOf: (e: SortEntry) => number;
  muted?: boolean;
}) {
  const [all, setAll] = useState(false);
  const shown = editable || all ? rows : rows.slice(0, PREVIEW_ROWS);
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
      {shown.map((e) => {
        const content = (
          <>
            <span style={{ flexGrow: 1, textAlign: 'left' }}>
              {e.name}
              <DepositBadge balance={depositOf(e)} />
            </span>
            <Tag entry={e} />
            <span style={{ minWidth: 44, textAlign: 'right', fontWeight: 600 }}>{formatK(e.amount)}</span>
          </>
        );
        return editable ? (
          <button key={e.id} type="button" className="group-row" aria-pressed={isSelected(e.id)} onClick={() => toggle(e.id)}>
            {content}
          </button>
        ) : (
          <div key={e.id} className="group-row" style={{ cursor: 'default' }}>
            {content}
          </div>
        );
      })}
      {shown.length < rows.length && (
        <button type="button" className="btn btn-ghost" style={{ width: '100%' }} onClick={() => setAll(true)}>
          Show all {rows.length}
        </button>
      )}
    </section>
  );
}

function Tag({ entry }: { entry: SortEntry }) {
  if (entry.noShow && isPaid(entry)) return <span className="tag tag-noshow">Paid, no-show</span>;
  if (entry.paidByDeposit) return <span className="tag tag-deposit">Deposit</span>;
  if (entry.type === 'MEMBER') return <span className="tag tag-member">Member</span>;
  return <span className="tag">Reclub</span>;
}

function RemoveButton({ label, disabled, onClick }: { label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" className="icon-btn" aria-label={label} disabled={disabled} onClick={onClick}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  );
}

function Expenses({
  sessionId,
  expenses,
  weeklyCost,
  editable,
  run,
  pending,
}: {
  sessionId: string;
  expenses: ExpenseRow[];
  weeklyCost: { name: string; amount: number };
  editable: boolean;
  run: Run;
  pending: boolean;
}) {
  const hasWeekly = expenses.some((x) => x.category.toUpperCase() === weeklyCost.name.toUpperCase());
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ category: '', amount: '' });

  const start = (category = '', amount = '') => {
    setDraft({ category, amount });
    setOpen(true);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const input = draft;
    run(
      () => addExpense(sessionId, input),
      (r) => !r.error && setOpen(false),
    );
  };

  return (
    <section className="group" aria-label="Expenses">
      <div className="group-head">
        <h2 className="display" style={{ fontSize: 16, margin: 0, flexGrow: 1 }}>
          Expenses
        </h2>
        <span className="small">From the club balance</span>
      </div>
      {expenses.map((x) => (
        <div key={x.id} className="group-row" style={{ cursor: 'default' }}>
          <span style={{ flexGrow: 1, fontWeight: 600 }}>{x.category}</span>
          <span style={{ fontWeight: 600 }}>−{formatRupiah(x.amount)}</span>
          {editable && <RemoveButton label={`Remove ${x.category}`} disabled={pending} onClick={() => run(() => deleteExpense(sessionId, x.id))} />}
        </div>
      ))}

      {editable &&
        (open ? (
          <form onSubmit={submit} className="expense-form">
            <div className="grid-2">
              <div className="field">
                <label htmlFor="x-category">What for</label>
                <div className="input-wrap">
                  <input id="x-category" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} placeholder="Photographer" autoComplete="off" />
                </div>
              </div>
              <div className="field">
                <label htmlFor="x-amount">Amount</label>
                <div className="input-wrap">
                  <span className="prefix" aria-hidden="true">
                    Rp
                  </span>
                  <input id="x-amount" inputMode="numeric" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} autoComplete="off" />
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
            {!hasWeekly && weeklyCost.amount > 0 && (
              <button type="button" className="dashed" onClick={() => start(weeklyCost.name, String(weeklyCost.amount))}>
                + {weeklyCost.name} · {formatRupiah(weeklyCost.amount)}
              </button>
            )}
            <button type="button" className="dashed" onClick={() => start()}>
              + Photographer, subsidy, other
            </button>
          </div>
        ))}
    </section>
  );
}
