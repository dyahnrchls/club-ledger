'use client';

import { useCallback, useState, useTransition } from 'react';
import { addAccount, renameAccount } from './actions.ts';
import type { ActionResult } from '../../lib/actor.ts';
import { UndoBar, type Undoable } from '../UndoBar.tsx';

interface Account {
  id: string;
  name: string;
  kind: 'ORGANIZER' | 'CASH';
}

/** Where players' money lands when sorting: each organizer's own account, and the cash box. */
export function Accounts({ accounts }: { accounts: Account[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [adding, setAdding] = useState<'ORGANIZER' | 'CASH' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [change, setChange] = useState<Undoable | null>(null);
  const [pending, startTransition] = useTransition();
  const close = useCallback(() => setChange(null), []);

  const run = (work: () => Promise<ActionResult>) => {
    setError(null);
    startTransition(async () => {
      const r = await work();
      if (r.error) return setError(r.error);
      setChange({ auditId: r.auditId!, summary: r.summary! });
      setEditing(null);
      setAdding(null);
      setName('');
    });
  };

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-label="Accounts">
      <div>
        <h2 className="display h-section">Accounts</h2>
        <div className="small">Where payments land when you sort a session. Renaming keeps every payment in it.</div>
      </div>
      <ul className="list card">
        {accounts.map((a) => (
          <li key={a.id} className="list-row">
            {editing === a.id ? (
              <form
                style={{ display: 'flex', gap: 6, flexGrow: 1 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  run(() => renameAccount(a.id, name));
                }}
              >
                <div className="input-wrap" style={{ flexGrow: 1 }}>
                  <input aria-label={`New name for ${a.name}`} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={40} />
                </div>
                <button type="submit" className="btn btn-primary btn-small" disabled={pending}>
                  Save
                </button>
              </form>
            ) : (
              <>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{a.name}</div>
                  <div className="small">{a.kind === 'CASH' ? 'Cash box' : 'Organizer’s account'}</div>
                </div>
                <button
                  type="button"
                  className="btn-head"
                  onClick={() => {
                    setEditing(a.id);
                    setName(a.name);
                    setError(null);
                  }}
                >
                  Rename
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      {adding ? (
        <form
          className="card form"
          style={{ gap: 10 }}
          onSubmit={(e) => {
            e.preventDefault();
            run(() => addAccount(name, adding));
          }}
        >
          <div className="segmented" role="group" aria-label="Kind of account">
            <button type="button" aria-pressed={adding === 'ORGANIZER'} onClick={() => setAdding('ORGANIZER')}>
              Organizer’s account
            </button>
            <button type="button" aria-pressed={adding === 'CASH'} onClick={() => setAdding('CASH')}>
              Cash box
            </button>
          </div>
          <label htmlFor="acc-name" style={{ fontSize: 13, fontWeight: 600 }}>
            Name
          </label>
          <div className="input-wrap">
            <input id="acc-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={adding === 'CASH' ? 'Cash' : 'Rio · transfer'} autoFocus maxLength={40} />
          </div>
          <div className="grid-2">
            <button type="button" className="btn btn-ghost" onClick={() => setAdding(null)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-small" disabled={pending || !name.trim()}>
              Add account
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="tool" onClick={() => setAdding('ORGANIZER')}>
          + Add account
        </button>
      )}
      {error && (
        <div className="notice notice-bad" role="alert">
          {error}
        </div>
      )}
      <UndoBar change={change} onClose={close} />
    </section>
  );
}
