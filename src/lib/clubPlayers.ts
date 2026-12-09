import { prisma } from './db.ts';
import type { ClubPlayer } from './importPlan.ts';

export async function clubPlayers(clubId: string): Promise<ClubPlayer[]> {
  const rows = await prisma.player.findMany({
    where: { clubId },
    include: { aliases: { select: { alias: true } } },
    orderBy: { name: 'asc' },
  });
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    type: p.type,
    priceOverride: p.priceOverride,
    aliases: p.aliases.map((a) => a.alias),
  }));
}
