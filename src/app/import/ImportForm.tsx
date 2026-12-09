'use client';

import { useActionState, useMemo, useState, type ReactNode } from 'react';
import { BackLink } from '../BackLink.tsx';
import { importSession } from './actions.ts';
import { formatDay, formatK } from '../../lib/format.ts';
import {
  buildImport,
  importCounts,
  unanswered,
  type Answers,
  type ClubPlayer,
  type ImportRow,
  type RowAnswer,
} from '../../lib/importPlan.ts';
import type { PlayerType } from '../../money.ts';
import { parseReclub, type ReclubSession } from '../../parse/reclub.ts';

interface Props {
  players: ClubPlayer[];
  prices: Record<PlayerType, number>;
}

type Parsed = { ok: true; session: ReclubSession } | { ok: false; error: string } | null;

function parse(text: string): Parsed {
  if (!text.trim()) return null;
  try {
    return { ok: true, session: parseReclub(text) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Couldn’t read the list.' };
  }
}

const PLACEHOLDER = `West Morning Basketball [30k]
Sat, Dec 12 @6:00 AM
Gor Kebon Jeruk
Participants (19)
1. Alya
2. Rio
…`;

export function ImportForm({ players, prices }: Props) {
  const [text, setText] = useState('');
  const [answers, setAnswers] = useState<Answers>({});
  const [state, action, pending] = useActionState(importSession, {});

  const parsed = useMemo(() => parse(text), [text]);
  const preview = useMemo(
    () => (parsed?.ok ? buildImport(parsed.session.participants, players) : null),
    [parsed, players],
  );
  const rows = preview?.rows ?? [];
  const counts = importCounts(rows, answers, players);
  const open = unanswered(rows, answers);

  const answer = (index: number, patch: RowAnswer) =>
    setAnswers((prev) => ({ ...prev, [index]: { ...prev[index], ...patch } }));

  const onText = (value: string) => {
    setText(value);
    setAnswers({}); // rows are renumbered when the list changes
  };

  const typeChoice = (row: ImportRow, sub: string) => {
    const type = answers[row.index]?.type ?? 'RECLUB';
    return (
      <Check key={`type-${row.index}`} title={`“${row.name}”`} sub={sub}>
        <Choice selected={type === 'RECLUB'} onClick={() => answer(row.index, { type: 'RECLUB' })}>
          Reclub · {formatK(prices.RECLUB)}
        </Choice>
        <Choice selected={type === 'MEMBER'} onClick={() => answer(row.index, { type: 'MEMBER' })}>
          Member · {formatK(prices.MEMBER)}
        </Choice>
      </Check>
    );
  };

  const checks: ReactNode[] = [];
  for (const row of rows) {
    const a = answers[row.index] ?? {};
    if (row.resolution.kind === 'choose') {
      const candidates = row.resolution.candidates;
      const first = candidates[0]!;
      checks.push(
        <Check
          key={`match-${row.index}`}
          title={`“${row.name}”`}
          sub={
            candidates.length === 1
              ? `Same person as “${first.name}” (${first.reason})?`
              : `Could be ${candidates.map((c) => `“${c.name}”`).join(' or ')}`
          }
          needsAnswer={a.link === undefined}
        >
          {candidates.map((c) => (
            <Choice key={c.playerId} selected={a.link === c.playerId} onClick={() => answer(row.index, { link: c.playerId })}>
              {candidates.length === 1 ? 'Same person' : `It’s ${c.name}`}
            </Choice>
          ))}
          <Choice selected={a.link === null} onClick={() => answer(row.index, { link: null })}>
            Someone new
          </Choice>
        </Check>,
      );
      if (a.link === null) checks.push(typeChoice(row, 'New to the club'));
    } else if (row.resolution.kind === 'new') {
      checks.push(typeChoice(row, 'First time in the club'));
    }
  }

  const s = parsed?.ok ? parsed.session : null;
  const canCreate = rows.length > 0 && open.length === 0 && !pending;
  const buttonLabel = pending
    ? 'Creating…'
    : open.length > 0
      ? `Check ${open.length} name${open.length > 1 ? 's' : ''} first`
      : `Create session · ${rows.length} player${rows.length === 1 ? '' : 's'}`;

  return (
    <main className="screen" style={{ paddingBottom: 0 }}>
      <div className="topbar" style={{ justifyContent: 'flex-start' }}>
        <BackLink />
        <h1 className="display" style={{ fontSize: 22, margin: 0 }}>
          Import from Reclub
        </h1>
      </div>

      <p className="small" style={{ fontSize: 13, margin: 0 }}>
        In Reclub, copy the full participant list and paste it here. You’ll mark anyone who didn’t come in the next step.
      </p>

      <label htmlFor="reclub-text" className="visually-hidden">
        Reclub list
      </label>
      <textarea
        id="reclub-text"
        className="paste"
        value={text}
        onChange={(e) => onText(e.target.value)}
        placeholder={PLACEHOLDER}
        spellCheck={false}
      />

      {parsed && !parsed.ok && (
        <div className="notice notice-bad" role="alert">
          {parsed.error}
        </div>
      )}

      {s && (
        <>
          <section className="card-dark" aria-label="Found in the list">
            <div className="label" style={{ fontSize: 12 }}>
              Found in the list
            </div>
            <div className="display" style={{ fontSize: 20 }}>
              {formatDay(s.date)} · {s.time}
            </div>
            <div style={{ fontSize: 14 }}>
              {[s.venue, `${rows.length} player${rows.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}
            </div>
            {s.organizers.length > 0 && (
              <div style={{ fontSize: 12, color: 'var(--faint-on-dark)' }}>
                The organizers block is skipped. Organizers who played are counted once, as players.
              </div>
            )}
          </section>

          {[...s.warnings, ...(preview?.duplicates.length ? [`Listed twice, counted once: ${preview.duplicates.join(', ')}`] : [])].map((w) => (
            <div key={w} className="notice">
              {w}
            </div>
          ))}

          <div className="stats-3">
            <Stat value={counts.MEMBER} label={`Member · ${formatK(prices.MEMBER)}`} color="#14532D" />
            <Stat value={counts.RECLUB} label={`Reclub · ${formatK(prices.RECLUB)}`} />
            <Stat value={counts.newFaces} label="New faces" color="#1E40AF" />
          </div>

          {checks.length > 0 && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <h2 className="display h-section">Check these</h2>
                <div className="small">The app remembers your answer next time</div>
              </div>
              {checks}
            </section>
          )}
        </>
      )}

      <div className="spacer" />

      <form action={action} className="footer-bar">
        <input type="hidden" name="text" value={text} />
        <input type="hidden" name="answers" value={JSON.stringify(answers)} />
        {state.error && (
          <div className="notice notice-bad" role="alert" style={{ marginBottom: 10 }}>
            {state.error}
          </div>
        )}
        <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={!canCreate}>
          {buttonLabel}
        </button>
      </form>
    </main>
  );
}

function Stat({ value, label, color }: { value: number; label: string; color?: string }) {
  return (
    <div className="stat">
      <div className="display" style={{ fontSize: 20, color }}>
        {value}
      </div>
      <div className="small">{label}</div>
    </div>
  );
}

function Check({ title, sub, needsAnswer, children }: { title: string; sub: string; needsAnswer?: boolean; children: ReactNode }) {
  return (
    <div className="check" data-open={needsAnswer ? 'true' : undefined} role="group" aria-label={title}>
      <div>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{title}</div>
        <div className="small">{sub}</div>
      </div>
      <div className="choices">{children}</div>
    </div>
  );
}

function Choice({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="choice" aria-pressed={selected} onClick={onClick}>
      {children}
    </button>
  );
}
