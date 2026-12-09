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
  { minSessions = 5, days = 60 } = {},
): string[] {
  const cutoff = new Date(today);
  cutoff.setUTCDate(cutoff.getUTCDate() - days);
  const cutoffIso = cutoff.toISOString().slice(0, 10);
  return playerIds.filter((id) => {
    const s = playerStats(id, sessions);
    return s.sessions >= minSessions && s.lastSeen !== null && s.lastSeen < cutoffIso;
  });
}
