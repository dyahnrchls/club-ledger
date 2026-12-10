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

const TRANSFER_SUFFIX = ' · transfer';

/** Lowercase names of the club's organizers, taken from their "<name> · transfer" accounts. */
export async function organizerNames(clubId: string): Promise<Set<string>> {
  const holders = await prisma.holder.findMany({
    where: { clubId, name: { endsWith: TRANSFER_SUFFIX } },
    select: { name: true },
  });
  return new Set(holders.map((h) => h.name.slice(0, -TRANSFER_SUFFIX.length).trim().toLowerCase()));
}
