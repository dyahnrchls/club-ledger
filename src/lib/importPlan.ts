/**
 * Turns a Reclub participant list into a session's players, step by step:
 *   1. buildImport: match each name to the club's players.
 *      A +1 guest ("Bima (Rio's +1)") is a player of their own and pays for themselves.
 *   2. The organizer answers the open questions ("Same person as …?", Member or Reclub…).
 *   3. resolveImport: checks the answers and says exactly what to save.
 * Pure functions, so the browser (live preview) and the server (saving) agree.
 */
import { matchName, normalize, type MatchResult } from '../match.ts';
import type { PlayerType } from '../money.ts';
import type { ReclubParticipant } from '../parse/reclub.ts';

export interface ClubPlayer {
  id: string;
  name: string;
  type: PlayerType;
  priceOverride: number | null;
  aliases: string[];
}

export type Resolution =
  | { kind: 'existing'; playerId: string }
  /** Looks like someone we know: the organizer must say yes or no. */
  | { kind: 'choose'; candidates: { playerId: string; name: string; reason: string }[] }
  | { kind: 'new' };

export interface ImportRow {
  index: number;
  name: string;
  resolution: Resolution;
}

export interface ImportPreview {
  rows: ImportRow[];
  /** Names listed more than once in the paste; only the first is kept. */
  duplicates: string[];
}

export interface RowAnswer {
  /** For a 'choose' row: the player it is, or null for someone new. */
  link?: string | null;
  /** For a new player: Member or Reclub. Defaults to Reclub. */
  type?: PlayerType;
}

export type Answers = Record<number, RowAnswer>;

export interface FinalRow {
  index: number;
  name: string;
  /** Set when this is an existing player. */
  playerId: string | null;
  /** Set when a new player must be created. */
  newType: PlayerType | null;
  /** Save the Reclub spelling as an alias, so next time it matches by itself. */
  addAlias: boolean;
}

export function buildImport(participants: ReclubParticipant[], players: ClubPlayer[]): ImportPreview {
  const known = players.map((p) => ({ id: p.id, name: p.name, aliases: p.aliases }));
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const kept: ReclubParticipant[] = [];

  for (const p of participants) {
    const key = normalize(p.name);
    if (!key) continue;
    if (seen.has(key)) duplicates.push(p.name);
    else {
      seen.add(key);
      kept.push(p);
    }
  }

  const rows = kept.map((p, index): ImportRow => ({
    index,
    name: p.name,
    resolution: toResolution(matchName(p.name, known)),
  }));
  return { rows, duplicates };
}

function toResolution(match: MatchResult): Resolution {
  if (match.kind === 'exact') return { kind: 'existing', playerId: match.playerId };
  if (match.kind === 'suggest') return { kind: 'choose', candidates: match.candidates };
  return { kind: 'new' };
}

/** Rows that still need an answer before the session can be created. */
export function unanswered(rows: ImportRow[], answers: Answers): ImportRow[] {
  return rows.filter((r) => r.resolution.kind === 'choose' && answers[r.index]?.link === undefined);
}

export type ResolveResult = { ok: true; rows: FinalRow[] } | { ok: false; error: string };

export function resolveImport(rows: ImportRow[], answers: Answers): ResolveResult {
  const final: FinalRow[] = [];
  const usedBy = new Map<string, string>();

  for (const row of rows) {
    const answer = answers[row.index] ?? {};
    let playerId: string | null = null;
    let addAlias = false;

    if (row.resolution.kind === 'existing') {
      playerId = row.resolution.playerId;
    } else if (row.resolution.kind === 'choose') {
      if (answer.link === undefined) return { ok: false, error: `Check “${row.name}” first.` };
      if (answer.link !== null) {
        if (!row.resolution.candidates.some((c) => c.playerId === answer.link)) {
          return { ok: false, error: `The list changed while you were checking “${row.name}”. Check it again.` };
        }
        playerId = answer.link;
        addAlias = true;
      }
    }

    if (playerId) {
      const other = usedBy.get(playerId);
      if (other) return { ok: false, error: `“${other}” and “${row.name}” are the same player. Pick “Different” for one.` };
      usedBy.set(playerId, row.name);
    }

    final.push({
      index: row.index,
      name: row.name,
      playerId,
      newType: playerId ? null : (answer.type ?? 'RECLUB'),
      addAlias,
    });
  }
  return { ok: true, rows: final };
}

/** Member / Reclub / new-face counts for the preview, using answers given so far. */
export function importCounts(rows: ImportRow[], answers: Answers, players: ClubPlayer[]) {
  const typeOf = new Map(players.map((p) => [p.id, p.type]));
  const counts = { MEMBER: 0, RECLUB: 0, newFaces: 0 };
  for (const row of rows) {
    const a = answers[row.index] ?? {};
    const id = row.resolution.kind === 'existing' ? row.resolution.playerId : row.resolution.kind === 'choose' ? a.link : null;
    if (id) counts[typeOf.get(id) ?? 'RECLUB']++;
    else {
      counts[a.type ?? 'RECLUB']++;
      if (row.resolution.kind === 'new' || a.link === null) counts.newFaces++;
    }
  }
  return counts;
}
