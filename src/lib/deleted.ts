import type { Db } from './db.ts';
import { KEEP_DELETED_DAYS, purgeCutoff } from './purge.ts';

const DAY = 24 * 60 * 60 * 1000;

/** Sessions still restorable, newest deletion first. */
export async function recentlyDeleted(db: Db, clubId: string, now = new Date()) {
  const rows = await db.session.findMany({
    where: { clubId, deletedAt: { gte: purgeCutoff(now) } },
    orderBy: { deletedAt: 'desc' },
    select: { id: true, date: true, deletedAt: true, _count: { select: { attendance: true } } },
  });
  return rows.map((s) => ({
    id: s.id,
    date: s.date.toISOString().slice(0, 10),
    players: s._count.attendance,
    daysLeft: Math.max(0, Math.ceil((s.deletedAt!.getTime() + KEEP_DELETED_DAYS * DAY - now.getTime()) / DAY)),
  }));
}
