'use client';

import { useCallback, useState, useTransition } from 'react';
import { changeOwnPrice, mergeInto, renameFromPlayerPage, type ActionResult } from '../actions.ts';
import { normalize } from '../../../match.ts';
import { formatK } from '../../../lib/format.ts';
import { UndoBar, type Undoable } from '../../UndoBar.tsx';

interface Props {
  player: { id: string; name: string; type: 'MEMBER' | 'RECLUB'; priceOverride: number | null };
  /** The normal price for their type. */
  normalPrice: number;
  others: { id: string; name: string; sessions: number }[];
}

type Panel = 'rename' | 'price' | 'merge';

/** Rename, Change price, Merge with…: each happens straight away, with Undo. */
export function PlayerActions({ player, normalPrice, others }: Props) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [change, setChange] = useState<Undoable | null>(null);
  const [pending, startTransition] = useTransition();
  const closeUndo = useCallback(() => setChange(null), []);

  const [name, setName] = useState(player.name);
  const [price, setPrice] = useState(player.priceOverride ? String(player.priceOverride) : '');
  const [query, setQuery] = useState('');

  const toggle = (p: Panel) => {
    setPanel(panel === p ? null : p);
    setError(null);
  };
  const run = (work: () => Promise<ActionResult>) => {
    setError(null);
    startTransition(async () => {
      const r = await work();
      if (r.error) return setError(r.error);
      setChange({ auditId: r.auditId!, summary: r.summary! });
      setPanel(null);
      setQuery('');
    });
  };

  const q = normalize(query);
  const matches = q ? others.filter((o) => normalize(o.name).includes(q)).slice(0, 8) : [];

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-label="Change this player">
      <div className="grid-3">
        {(
          [
            ['rename', 'Rename'],
            ['price', 'Change price'],
            ['merge', 'Merge with…'],
          ] as const
        ).map(([p, label]) => (
          <button key={p} type="button" className="btn btn-outline" style={{ padding: '0 6px' }} aria-expanded={panel === p} onClick={() => toggle(p)}>
            {label}
          </button>
        ))}
      </div>

      {panel === 'rename' && (
        <form
          className="card form"
          style={{ gap: 10 }}
          onSubmit={(e) => {
            e.preventDefault();
            run(() => renameFromPlayerPage(player.id, name));
          }}
        >
          <label htmlFor="p-name" style={{ fontSize: 13, fontWeight: 600 }}>
            New name
          </label>
          <div style={{ display: 'flex', gap: 6 }}>
            <div className="input-wrap" style={{ flexGrow: 1 }}>
              <input id="p-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoFocus maxLength={60} />
            </div>
            <button type="submit" className="btn btn-primary btn-small" disabled={pending}>
              Save
            </button>
          </div>
          <div className="small">“{player.name}” is kept as another spelling, so Reclub lists still match it.</div>
        </form>
      )}

      {panel === 'price' && (
        <form
          className="card form"
          style={{ gap: 10 }}
          onSubmit={(e) => {
            e.preventDefault();
            run(() => changeOwnPrice(player.id, price));
          }}
        >
          <label htmlFor="p-price" style={{ fontSize: 13, fontWeight: 600 }}>
            {player.name}’s own price
          </label>
          <div style={{ display: 'flex', gap: 6 }}>
            <div className="input-wrap" style={{ flexGrow: 1 }}>
              <span className="prefix" aria-hidden="true">
                Rp
              </span>
              <input id="p-price" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="25000" autoComplete="off" autoFocus />
            </div>
            <button type="submit" className="btn btn-primary btn-small" disabled={pending || !price.trim()}>
              Save
            </button>
          </div>
          {player.priceOverride !== null && (
            <button type="button" className="link-btn" disabled={pending} onClick={() => run(() => changeOwnPrice(player.id, ''))}>
              Use the normal {player.type === 'MEMBER' ? 'Member' : 'Reclub'} price again ({formatK(normalPrice)})
            </button>
          )}
          <div className="small">From the next session on. Past sessions keep what they were charged. To fix just one session, change the amount on that session instead.</div>
        </form>
      )}

      {panel === 'merge' && (
        <div className="card form" style={{ gap: 10 }}>
          <div className="small">
            Same person written another way? Find the other spelling. Its sessions move to <strong>{player.name}</strong>, and the spelling is
            kept for future imports. You can undo it straight after.
          </div>
          <label htmlFor="merge-search" className="visually-hidden">
            Find the other spelling
          </label>
          <div className="input-wrap">
            <input id="merge-search" type="search" placeholder="Other spelling, e.g. fadli" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" autoFocus />
          </div>
          {matches.length > 0 && (
            <ul className="list" style={{ padding: 0 }}>
              {matches.map((m) => (
                <li key={m.id} className="list-row">
                  <div>
                    <div style={{ fontWeight: 600 }}>{m.name}</div>
                    <div className="small">
                      {m.sessions} session{m.sessions === 1 ? '' : 's'}
                    </div>
                  </div>
                  <button type="button" className="btn-head" disabled={pending} onClick={() => run(() => mergeInto(player.id, m.id))}>
                    Merge into {player.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error && (
        <div className="notice notice-bad" role="alert">
          {error}
        </div>
      )}
      <UndoBar change={change} onClose={closeUndo} />
    </section>
  );
}
