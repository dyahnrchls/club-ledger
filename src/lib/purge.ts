import type { Db } from './db.ts';

/** Deleted sessions can be restored for this long, then they are removed for good. */
export const KEEP_DELETED_DAYS = 30;

export const purgeCutoff = (now: Date) => new Date(now.getTime() - KEEP_DELETED_DAYS * 24 * 60 * 60 * 1000);

/**
 * Removes sessions deleted more than 30 days ago, with everything recorded on them.
 * Their History rows stay (without the session), so the club can still see who deleted what.
 */
export async function purgeDeleted(db: Db, now = new Date()): Promise<number> {
  const old = await db.session.findMany({ where: { deletedAt: { lt: purgeCutoff(now) } }, select: { id: true } });
  const ids = old.map((s) => s.id);
  if (ids.length === 0) return 0;
  const sessionId = { in: ids };
  await db.$transaction([
    db.auditLog.updateMany({ where: { sessionId }, data: { sessionId: null } }),
    db.attendance.deleteMany({ where: { sessionId } }),
    db.expense.deleteMany({ where: { sessionId } }),
    db.adjustment.deleteMany({ where: { sessionId } }),
    db.depositTopup.deleteMany({ where: { sessionId } }),
    db.session.deleteMany({ where: { id: sessionId } }),
  ]);
  return ids.length;
}
