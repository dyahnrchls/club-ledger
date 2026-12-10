'use client';

import { useState, useTransition } from 'react';
import { mergePlayers, setPlayerPrice } from '../actions.ts';
import { normalize } from '../../../match.ts';

interface Props {
  player: { id: string; name: string; type: 'MEMBER' | 'RECLUB'; priceOverride: number | null };
  others: { id: string; name: string; sessions: number }[];
}

export function PlayerActions({ player, others }: Props) {
  const [panel, setPanel] = useState<'price' | 'merge' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  const [type, setType] = useState(player.type);
  const [price, setPrice] = useState(player.priceOverride ? String(player.priceOverride) : '');
  const [query, setQuery] = useState('');
  const [pick, setPick] = useState<{ id: string; name: string; sessions: number } | null>(null);

  const open = (p: 'price' | 'merge') => {
    setPanel(panel === p ? null : p);
    setError(null);
    setSaved(false);
  };

  const q = normalize(query);
  const matches = q ? others.filter((o) => normalize(o.name).includes(q)).slice(0, 8) : [];

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="grid-2">
        <button type="button" className="btn btn-outline" aria-expanded={panel === 'price'} onClick={() => open('price')}>
          Change price
        </button>
        <button type="button" className="btn btn-outline" aria-expanded={panel === 'merge'} onClick={() => open('merge')}>
          Merge with…
        </button>
      </div>

      {panel === 'price' && (
        <form
          className="card form"
          style={{ gap: 12 }}
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            startTransition(async () => {
              const r = await setPlayerPrice(player.id, { type, price });
              if (r.error) setError(r.error);
              else {
                setSaved(true);
                setPanel(null);
              }
            });
          }}
        >
          <div className="choices" role="group" aria-label="Player type">
            <button type="button" className="choice" aria-pressed={type === 'MEMBER'} onClick={() => setType('MEMBER')}>
              Member
            </button>
            <button type="button" className="choice" aria-pressed={type === 'RECLUB'} onClick={() => setType('RECLUB')}>
              Reclub
            </button>
          </div>
          <div className="field">
            <label htmlFor="p-price">Fixed price (optional)</label>
            <div className="hint">Leave empty to use the club’s Member or Reclub price.</div>
            <div className="input-wrap">
              <span className="prefix" aria-hidden="true">
                Rp
              </span>
              <input id="p-price" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} autoComplete="off" />
            </div>
          </div>
          <div className="small">Only new sessions use this. Past sessions keep the price they were played at.</div>
          <button type="submit" className="btn btn-primary btn-small" disabled={pending}>
            Save
          </button>
        </form>
      )}

      {panel === 'merge' && (
        <div className="card form" style={{ gap: 12 }}>
          {!pick ? (
            <>
              <div className="small">
                Same person written another way? Find the other spelling. Its sessions move to <strong>{player.name}</strong>, and the
                spelling is remembered for future imports.
              </div>
              <div className="field">
                <label htmlFor="merge-search" className="visually-hidden">
                  Find the other spelling
                </label>
                <div className="input-wrap">
                  <input
                    id="merge-search"
                    type="search"
                    placeholder="Other spelling, e.g. fadli"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    autoComplete="off"
                    autoFocus
                  />
                </div>
              </div>
              {matches.length > 0 && (
                <ul className="list" style={{ padding: 0 }}>
                  {matches.map((m) => (
                    <li key={m.id}>
                      <button type="button" className="group-row" onClick={() => setPick(m)}>
                        <span style={{ flexGrow: 1, textAlign: 'left', fontWeight: 600 }}>{m.name}</span>
                        <span className="small">
                          {m.sessions} session{m.sessions === 1 ? '' : 's'}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <>
              <div style={{ fontSize: 15, lineHeight: 1.5 }}>
                Merge <strong>{pick.name}</strong> into <strong>{player.name}</strong>? {pick.name}’s {pick.sessions} session
                {pick.sessions === 1 ? '' : 's'} will count for {player.name}, and “{pick.name}” will be removed from the player list.
              </div>
              <div className="small">This can’t be undone from the app.</div>
              <div className="grid-2">
                <button type="button" className="btn btn-ghost" onClick={() => setPick(null)}>
                  Back
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-small"
                  disabled={pending}
                  onClick={() => {
                    setError(null);
                    startTransition(async () => {
                      const r = await mergePlayers(player.id, pick.id);
                      if (r?.error) setError(r.error);
                    });
                  }}
                >
                  Merge
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {error && (
        <div className="notice notice-bad" role="alert">
          {error}
        </div>
      )}
      {saved && <div className="notice notice-good">Saved.</div>}
    </section>
  );
}
