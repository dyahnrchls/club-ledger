'use client';

import Link from 'next/link';
import { useState } from 'react';
import { normalize } from '../../match.ts';
import { formatDay } from '../../lib/format.ts';

export interface PlayerRow {
  id: string;
  name: string;
  type: 'MEMBER' | 'RECLUB';
  sessions: number;
  lastSeen: string | null;
}

export function PlayerList({ players }: { players: PlayerRow[] }) {
  const [query, setQuery] = useState('');
  const q = normalize(query);
  const shown = q ? players.filter((p) => normalize(p.name).includes(q)) : players;

  return (
    <>
      <div className="field">
        <label htmlFor="player-search" className="visually-hidden">
          Search players
        </label>
        <div className="input-wrap">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" style={{ color: 'var(--muted)' }}>
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </svg>
          <input id="player-search" type="search" placeholder="Search by name" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
        </div>
      </div>
      {shown.length === 0 ? (
        <div className="card empty">
          <div style={{ fontWeight: 600 }}>No one called “{query}”</div>
        </div>
      ) : (
        <ul className="list card">
          {shown.map((p) => (
            <li key={p.id}>
              <Link href={`/players/${p.id}`} className="list-row list-link">
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{p.name}</div>
                  <div className="small">
                    {p.sessions} session{p.sessions === 1 ? '' : 's'}
                    {p.lastSeen ? ` · last ${formatDay(p.lastSeen).split(', ')[1]}` : ''}
                  </div>
                </div>
                <span className={p.type === 'MEMBER' ? 'tag tag-member' : 'tag'}>{p.type === 'MEMBER' ? 'Member' : 'Reclub'}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
