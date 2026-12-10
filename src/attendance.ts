import type { Session } from './money.ts';

export interface PlayerStats {
  sessions: number;
  sessionsHeld: number;
  firstSeen: string | null;
  lastSeen: string | null;
  /** Consecutive most recent sessions attended. */
  streak: number;
}

const live = (sessions: Session[]) =>
  sessions.filter((s) => !s.deletedAt).sort((a, b) => a.date.localeCompare(b.date));

const came = (s: Session, playerId: string) =>
  s.entries.some((e) => e.playerId === playerId && !e.noShow);

/** A paid no-show does not count as attending. */
export function playerStats(playerId: string, sessions: Session[]): PlayerStats {
  const held = live(sessions);
  const attended = held.filter((s) => came(s, playerId));

  let streak = 0;
  for (let i = held.length - 1; i >= 0; i--) {
    if (!came(held[i]!, playerId)) break;
    streak++;
  }

  return {
    sessions: attended.length,
    sessionsHeld: held.length,
    firstSeen: attended[0]?.date ?? null,
    lastSeen: attended.at(-1)?.date ?? null,
    streak,
  };
}

/** Regulars (minSessions+) who haven't come for `days` days. */
export function goneQuiet(
  playerIds: string[],
  sessions: Session[],
  today: string,
  options: { minSessions?: number; days?: number } = {},
): string[] {
  return quietRegulars(
    playerIds.map((id) => ({ id, ...playerStats(id, sessions) })),
    today,
    options,
  );
}

/** goneQuiet() from counts the database already added up (see clubPlayerCounts). */
export function quietRegulars(
  players: { id: string; sessions: number; lastSeen: string | null }[],
  today: string,
  { minSessions = 5, days = 60 } = {},
): string[] {
  const cutoff = new Date(today);
  cutoff.setUTCDate(cutoff.getUTCDate() - days);
  const cutoffIso = cutoff.toISOString().slice(0, 10);
  return players.filter((p) => p.sessions >= minSessions && p.lastSeen !== null && p.lastSeen < cutoffIso).map((p) => p.id);
}

export interface MonthAttendance {
  month: string; // "2026-04"
  came: number;
  held: number;
}

/** Per month: how many sessions were held and how many this player came to. */
export function monthlyAttendance(playerId: string, sessions: Session[]): MonthAttendance[] {
  const months = new Map<string, MonthAttendance>();
  for (const s of live(sessions)) {
    const month = s.date.slice(0, 7);
    const m = months.get(month) ?? { month, came: 0, held: 0 };
    m.held++;
    if (came(s, playerId)) m.came++;
    months.set(month, m);
  }
  return [...months.values()];
}

/** The account a player pays into most often (by id), or null if they never paid one. */
export function usualHolder(playerId: string, sessions: Session[]): string | null {
  const counts = new Map<string, number>();
  for (const s of live(sessions)) {
    for (const e of s.entries) {
      if (e.playerId === playerId && e.paidTo && e.paidTo !== 'DEPOSIT') counts.set(e.paidTo, (counts.get(e.paidTo) ?? 0) + 1);
    }
  }
  let best: string | null = null;
  for (const [holder, n] of counts) if (best === null || n > counts.get(best)!) best = holder;
  return best;
}
