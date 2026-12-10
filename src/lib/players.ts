import { playerStats, type PlayerStats } from '../attendance.ts';
import { prisma } from './db.ts';
import { clubLedger } from './ledger.ts';

export interface PlayerSummary {
  id: string;
  name: string;
  type: 'MEMBER' | 'RECLUB';
  priceOverride: number | null;
  stats: PlayerStats;
}

/** Every player of the club with their attendance, most sessions first. */
export async function clubPlayerSummaries(clubId: string) {
  const [players, events] = await Promise.all([
    prisma.player.findMany({ where: { clubId }, select: { id: true, name: true, type: true, priceOverride: true } }),
    clubLedger(clubId),
  ]);
  const sessions = events.flatMap((e) => (e.kind === 'SESSION' ? [e.session] : []));
  const list: PlayerSummary[] = players.map((p) => ({ ...p, stats: playerStats(p.id, sessions) }));
  list.sort((a, b) => b.stats.sessions - a.stats.sessions || a.name.localeCompare(b.name));
  return { players: list, sessions };
}
