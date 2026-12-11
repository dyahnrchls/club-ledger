/**
 * The History, a page at a time: newest first, the club's whole log or one session's.
 * Paged by cursor (the last row's id), so changes made meanwhile don't shift pages.
 */
import type { Db } from './db.ts';

export const HISTORY_PAGE_SIZE = 30;

export interface HistoryPageRow {
  id: string;
  action: string;
  before: unknown;
  after: unknown;
  at: Date;
  actorId: string;
  actorName: string;
  session: { id: string; date: string } | null;
}

export async function historyPage(
  db: Db,
  clubId: string,
  { sessionId, after, take = HISTORY_PAGE_SIZE }: { sessionId?: string; after?: string; take?: number } = {},
): Promise<{ rows: HistoryPageRow[]; next: string | null }> {
  const where = { clubId, ...(sessionId ? { sessionId } : {}) };
  // A cursor from another club or session (an edited link) just starts from the newest.
  const cursorOk = after ? (await db.auditLog.count({ where: { ...where, id: after } })) === 1 : false;
  const found = await db.auditLog.findMany({
    where,
    orderBy: [{ at: 'desc' }, { id: 'desc' }],
    take: take + 1,
    ...(cursorOk ? { cursor: { id: after }, skip: 1 } : {}),
    select: {
      id: true,
      action: true,
      before: true,
      after: true,
      at: true,
      actorId: true,
      actor: { select: { name: true } },
      session: { select: { id: true, date: true } },
    },
  });
  const rows = found.slice(0, take).map(({ actor, session, ...r }) => ({
    ...r,
    actorName: actor.name.trim().split(/\s+/)[0] ?? actor.name,
    session: session ? { id: session.id, date: session.date.toISOString().slice(0, 10) } : null,
  }));
  return { rows, next: found.length > take ? rows.at(-1)!.id : null };
}

/** Attendance ids the rows mention without a name (older rows), to look the names up once. */
export function entryIdsIn(rows: { before: unknown; after: unknown }[]): string[] {
  const ids = new Set<string>();
  const walk = (v: unknown) => {
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.ids)) for (const id of o.ids) if (typeof id === 'string') ids.add(id);
    for (const key of ['entries'] as const) {
      if (Array.isArray(o[key])) for (const e of o[key] as unknown[]) if (e && typeof (e as { id?: unknown }).id === 'string' && !(e as { name?: unknown }).name) ids.add((e as { id: string }).id);
    }
  };
  for (const r of rows) {
    walk(r.before);
    walk(r.after);
  }
  return [...ids];
}
