/** The History a page at a time: newest first, by cursor, whole club or one session. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../src/lib/db.ts';
import { entryIdsIn, historyPage } from '../src/lib/historyPage.ts';
import { testDb } from './helpers/pglite.ts';

let db: Db;
let close: () => Promise<void>;

beforeAll(async () => {
  ({ db, close } = await testDb());
  await db.user.create({ data: { id: 'u', email: 'u@example.com', name: 'Dyah Nurcahyani', googleId: 'g' } });
  await db.club.createMany({ data: [{ id: 'club', name: 'Club' }, { id: 'other', name: 'Other' }] });
  await db.session.create({ data: { id: 's1', clubId: 'club', date: new Date('2026-12-12'), createdById: 'u' } });
  // 7 changes a minute apart: a0 (oldest) … a6 (newest); every other one on the session.
  await db.auditLog.createMany({
    data: Array.from({ length: 7 }, (_, i) => ({
      id: `a${i}`,
      clubId: 'club',
      sessionId: i % 2 === 0 ? 's1' : null,
      actorId: 'u',
      action: 'session.close',
      at: new Date(Date.UTC(2026, 11, 12, 9, i)),
    })),
  });
  await db.auditLog.create({ data: { id: 'x', clubId: 'other', actorId: 'u', action: 'session.close' } });
}, 60_000);

afterAll(async () => close?.());

describe('history pages', () => {
  it('newest first, a page at a time, until there are no more', async () => {
    const p1 = await historyPage(db, 'club', { take: 3 });
    expect(p1.rows.map((r) => r.id)).toEqual(['a6', 'a5', 'a4']);
    expect(p1.rows[0]).toMatchObject({ actorName: 'Dyah', session: { id: 's1', date: '2026-12-12' } });
    expect(p1.rows[1]!.session).toBeNull();
    const p2 = await historyPage(db, 'club', { take: 3, after: p1.next! });
    expect(p2.rows.map((r) => r.id)).toEqual(['a3', 'a2', 'a1']);
    const p3 = await historyPage(db, 'club', { take: 3, after: p2.next! });
    expect(p3).toMatchObject({ rows: [{ id: 'a0' }], next: null });
  });

  it('one session’s changes; a cursor from elsewhere starts at the newest', async () => {
    expect((await historyPage(db, 'club', { sessionId: 's1' })).rows.map((r) => r.id)).toEqual(['a6', 'a4', 'a2', 'a0']);
    expect((await historyPage(db, 'club', { sessionId: 's1', take: 2, after: 'a5' })).rows.map((r) => r.id)).toEqual(['a6', 'a4']);
    expect((await historyPage(db, 'club', { take: 1, after: 'x' })).rows.map((r) => r.id)).toEqual(['a6']);
    expect((await historyPage(db, 'other')).rows.map((r) => r.id)).toEqual(['x']);
  });

  it('finds entries mentioned without a name', () => {
    expect(
      entryIdsIn([
        { before: { entries: [{ id: 'e1' }, { id: 'e2', name: 'Nabila' }] }, after: { ids: ['e3', 4] } },
        { before: null, after: 'text' },
      ]).sort(),
    ).toEqual(['e1', 'e3']);
  });
});
