/**
 * Session changes against a real Postgres (PGlite): each writes one audit row, and Undo puts it back.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/lib/db.ts';
import {
  addExpense,
  addPlayer,
  deleteExpense,
  deleteSession,
  moveEntries,
  OpError,
  removeEntries,
  renamePlayer,
  repaste,
  restoreSession,
  setStatus,
  undo,
  UNDO_WINDOW_MS,
} from '../src/lib/sessionOps.ts';
import { testDb } from './helpers/pglite.ts';

let db: Db;
let close: () => Promise<void>;
const actor = { userId: 'u', clubId: 'club' };
const stranger = { userId: 'u2', clubId: 'other' };
const NOW = new Date('2026-12-12T03:00:00Z');

beforeAll(async () => {
  ({ db, close } = await testDb());
  await db.user.createMany({ data: [{ id: 'u', email: 'u@example.com', name: 'Dyah', googleId: 'g' }, { id: 'u2', email: 'x@example.com', name: 'X', googleId: 'g2' }] });
  await db.club.createMany({ data: [{ id: 'club', name: 'Club' }, { id: 'other', name: 'Other' }] });
  await db.holder.createMany({ data: [{ id: 'dy', clubId: 'club', name: 'Dyah · transfer' }, { id: 'al', clubId: 'club', name: 'Alyssa · transfer' }] });
}, 60_000);

afterAll(async () => close?.());

const PLAYERS = [
  { id: 'mega', name: 'Mega', type: 'MEMBER' as const },
  { id: 'dina', name: 'dina', type: 'RECLUB' as const },
  { id: 'rio', name: 'Rio', type: 'RECLUB' as const },
  { id: 'sari', name: 'Sari', type: 'MEMBER' as const },
  { id: 'old', name: 'Oldie', type: 'RECLUB' as const },
  { id: 'paidgone', name: 'Paid Gone', type: 'RECLUB' as const },
  { id: 'hendrik', name: 'Hendrik', type: 'RECLUB' as const },
];

beforeEach(async () => {
  await db.auditLog.deleteMany();
  await db.attendance.deleteMany();
  await db.expense.deleteMany();
  await db.session.deleteMany();
  await db.playerAlias.deleteMany();
  await db.player.deleteMany();
  await db.player.createMany({ data: PLAYERS.map((p) => ({ ...p, clubId: 'club' })) });
  await db.session.create({ data: { id: 's', clubId: 'club', date: new Date('2026-12-12'), createdById: 'u' } });
  await db.attendance.createMany({
    data: [
      { id: 'a-mega', sessionId: 's', playerId: 'mega', amount: 20_000, holderId: 'dy' },
      { id: 'a-dina', sessionId: 's', playerId: 'dina', amount: 30_000 },
      { id: 'a-old', sessionId: 's', playerId: 'old', amount: 30_000 }, // unsorted, not on the new list
      { id: 'a-paidgone', sessionId: 's', playerId: 'paidgone', amount: 30_000, holderId: 'al' }, // sorted, not on the new list
      { id: 'a-absent', sessionId: 's', playerId: 'hendrik', amount: 30_000, noShow: true }, // didn't come, not on the list
    ],
  });
});

const audits = () => db.auditLog.findMany({ orderBy: { at: 'asc' } });
const entries = () => db.attendance.findMany({ where: { sessionId: 's' }, orderBy: { id: 'asc' } });

const PASTE = `West Morning Basketball [30k]
Sat, Dec 12 @6:00 AM
Gor Kebon Jeruk
Participants (6)
1. Mega
2. dina
3. Rio
4. Hendra Wijaya
5. Hendrick
6. Sarii`;

describe('each change writes exactly one audit entry', () => {
  it.each([
    ['move', () => moveEntries(db, actor, 's', ['a-dina'], { kind: 'holder', holderId: 'al' }), 'attendance.move'],
    ['add', () => addPlayer(db, actor, 's', { playerId: 'sari' }), 'attendance.add'],
    ['add new', () => addPlayer(db, actor, 's', { name: 'Budi' }), 'attendance.add'],
    ['remove', () => removeEntries(db, actor, 's', ['a-dina', 'a-old']), 'attendance.remove'],
    ['rename', () => renamePlayer(db, actor, 'dina', 'Dina', 's'), 'player.rename'],
    ['paste again', () => repaste(db, actor, 's', PASTE, NOW), 'session.repaste'],
    ['delete', () => deleteSession(db, actor, 's'), 'session.delete'],
    ['close', () => setStatus(db, actor, 's', 'CLOSED'), 'session.close'],
    ['expense', () => addExpense(db, actor, 's', { category: 'Photographer', amount: 50_000 }), 'expense.add'],
  ])('%s', async (_, run, action) => {
    const { auditId } = await run();
    const rows = await audits();
    expect(rows.map((r) => [r.id, r.action, r.clubId, r.actorId])).toEqual([[auditId, action, 'club', 'u']]);
  });
});

describe('moving players', () => {
  it('saves where they were, and Undo puts them back', async () => {
    const { auditId, summary } = await moveEntries(db, actor, 's', ['a-dina', 'a-mega'], { kind: 'deposit' });
    expect(summary).toBe('Moved dina and Mega to Paid by deposit'); // from two different groups
    expect((await entries()).filter((e) => e.paidByDeposit).map((e) => e.id)).toEqual(['a-dina', 'a-mega']);
    await undo(db, actor, auditId, new Date());
    const after = await entries();
    expect(after.find((e) => e.id === 'a-mega')).toMatchObject({ holderId: 'dy', paidByDeposit: false });
    expect(after.find((e) => e.id === 'a-dina')).toMatchObject({ holderId: null, paidByDeposit: false });
  });

  it('names one starting group when they all came from it', async () => {
    const { summary } = await moveEntries(db, actor, 's', ['a-dina'], { kind: 'holder', holderId: 'dy' });
    expect(summary).toBe('Moved dina from Not sorted to Dyah · transfer');
  });
});

describe('remove + undo', () => {
  it('restores exactly the same rows', async () => {
    const before = await entries();
    const { auditId, summary } = await removeEntries(db, actor, 's', ['a-mega', 'a-absent']);
    expect(summary).toBe('Removed Mega and Hendrik');
    expect((await entries()).map((e) => e.id)).toEqual(['a-dina', 'a-old', 'a-paidgone']);
    const result = await undo(db, actor, auditId, new Date());
    expect(result.summary).toBe('Undone: removed Mega and Hendrik');
    expect(await entries()).toEqual(before);
    expect((await audits()).map((a) => a.action)).toEqual(['attendance.remove', 'undo']);
  });

  it('only once, only by the same club, only for a while', async () => {
    const { auditId } = await removeEntries(db, actor, 's', ['a-mega']);
    await expect(undo(db, stranger, auditId)).rejects.toThrow(OpError);
    await expect(undo(db, actor, auditId, new Date(Date.now() + UNDO_WINDOW_MS + 1000))).rejects.toThrow('Too late');
    await undo(db, actor, auditId, new Date());
    await expect(undo(db, actor, auditId, new Date())).rejects.toThrow('Already undone');
  });

  it('refuses when the player was added again meanwhile, changing nothing', async () => {
    const { auditId } = await removeEntries(db, actor, 's', ['a-mega']);
    await addPlayer(db, actor, 's', { playerId: 'mega' });
    await expect(undo(db, actor, auditId, new Date())).rejects.toThrow('Nothing was undone');
    expect((await entries()).filter((e) => e.playerId === 'mega')).toHaveLength(1);
  });
});

describe('paste Reclub list again', () => {
  it('adds new names, keeps everyone sorted, drops unsorted people no longer listed', async () => {
    const { summary } = await repaste(db, actor, 's', PASTE, NOW);
    // "Sarii" looks like Sari, who isn't here: asked, never guessed.
    // "Hendrick" looks like Hendrik, who is already in this session (didn't come): kept as is, nothing added.
    expect(summary).toBe('+2 added, 1 removed, check “Sarii”');
    const rows = await db.attendance.findMany({ where: { sessionId: 's' }, include: { player: true } });
    const byName = Object.fromEntries(rows.map((r) => [r.player.name, r]));
    expect(Object.keys(byName).sort()).toEqual(['Hendra Wijaya', 'Hendrik', 'Mega', 'Paid Gone', 'Rio', 'dina']);
    expect(byName['Mega']).toMatchObject({ id: 'a-mega', holderId: 'dy' }); // untouched
    expect(byName['Paid Gone']).toMatchObject({ id: 'a-paidgone', holderId: 'al' }); // sorted: stays though not listed
    expect(byName['Rio']).toMatchObject({ holderId: null, amount: 30_000 });
    expect(byName['Hendra Wijaya']).toMatchObject({ holderId: null, amount: 30_000 });
    expect(await db.player.findFirst({ where: { name: 'Hendra Wijaya' } })).toMatchObject({ type: 'RECLUB', clubId: 'club' });
  });

  it('pasting the same list twice changes nothing the second time', async () => {
    await repaste(db, actor, 's', PASTE, NOW);
    const once = await entries();
    const { summary } = await repaste(db, actor, 's', PASTE, NOW);
    expect(summary).toBe('+0 added, 0 removed, check “Sarii”');
    expect(await entries()).toEqual(once);
  });

  it('undo takes the added people out and puts the dropped ones back', async () => {
    const before = await entries();
    const { auditId } = await repaste(db, actor, 's', PASTE, NOW);
    await undo(db, actor, auditId, new Date());
    expect(await entries()).toEqual(before);
  });

  it('refuses a list for another day', async () => {
    await expect(repaste(db, actor, 's', PASTE.replace('Dec 12', 'Dec 19'), NOW)).rejects.toThrow('That list is for Sat, 19 Dec');
  });
});

describe('add player', () => {
  it('uses the club price, and an existing player when the typed name is theirs', async () => {
    await addPlayer(db, actor, 's', { playerId: 'sari' });
    await addPlayer(db, actor, 's', { name: '  rio ' });
    const rows = await db.attendance.findMany({ where: { sessionId: 's', playerId: { in: ['sari', 'rio'] } } });
    expect(rows.map((r) => [r.playerId, r.amount]).sort()).toEqual([['rio', 30_000], ['sari', 20_000]]);
    expect(await db.player.count({ where: { name: { equals: 'rio', mode: 'insensitive' } } })).toBe(1);
  });

  it('refuses someone already in the session', async () => {
    await expect(addPlayer(db, actor, 's', { playerId: 'mega' })).rejects.toThrow('Mega is already in this session.');
  });
});

describe('rename', () => {
  it('keeps the old spelling as an alias, and undo takes it back', async () => {
    const { auditId } = await renamePlayer(db, actor, 'dina', 'Dina Lestari', 's');
    expect(await db.playerAlias.findMany({ where: { playerId: 'dina' }, select: { alias: true } })).toEqual([{ alias: 'dina' }]);
    await undo(db, actor, auditId, new Date());
    expect((await db.player.findUnique({ where: { id: 'dina' } }))?.name).toBe('dina');
    expect(await db.playerAlias.count({ where: { playerId: 'dina' } })).toBe(0);
  });

  it('refuses a name another player has: that is a merge', async () => {
    await expect(renamePlayer(db, actor, 'dina', 'MEGA')).rejects.toThrow('Merge with…');
  });
});

describe('delete session', () => {
  it('soft deletes; undo and restore bring it back', async () => {
    const { auditId } = await deleteSession(db, actor, 's');
    expect((await db.session.findUnique({ where: { id: 's' } }))?.deletedAt).not.toBeNull();
    await expect(moveEntries(db, actor, 's', ['a-dina'], { kind: 'absent' })).rejects.toThrow('deleted');
    await undo(db, actor, auditId, new Date());
    expect((await db.session.findUnique({ where: { id: 's' } }))?.deletedAt).toBeNull();

    await deleteSession(db, actor, 's');
    await restoreSession(db, actor, 's');
    expect((await db.session.findUnique({ where: { id: 's' } }))?.deletedAt).toBeNull();
    await expect(restoreSession(db, actor, 's')).rejects.toThrow('Recently deleted');
  });
});

describe('expenses', () => {
  it('delete + undo puts the same expense back', async () => {
    await addExpense(db, actor, 's', { category: 'GOR', amount: 110_000 });
    const x = (await db.expense.findFirst())!;
    const { auditId } = await deleteExpense(db, actor, 's', x.id);
    expect(await db.expense.count()).toBe(0);
    await undo(db, actor, auditId, new Date());
    expect(await db.expense.findFirst()).toEqual(x);
  });
});

describe('purge after 30 days', () => {
  it('removes only sessions deleted more than 30 days ago, keeping their History', async () => {
    const { purgeDeleted } = await import('../src/lib/purge.ts');
    const { recentlyDeleted } = await import('../src/lib/deleted.ts');
    await db.session.create({ data: { id: 'old', clubId: 'club', date: new Date('2026-10-03'), createdById: 'u' } });
    await db.attendance.create({ data: { sessionId: 'old', playerId: 'mega', amount: 20_000, holderId: 'dy' } });
    await deleteSession(db, actor, 'old', new Date('2026-11-01T00:00:00Z'));
    await deleteSession(db, actor, 's', new Date('2026-12-10T00:00:00Z'));
    const now = new Date('2026-12-12T00:00:00Z');

    expect(await recentlyDeleted(db, 'club', now)).toEqual([{ id: 's', date: '2026-12-12', players: 5, daysLeft: 28 }]);
    expect(await purgeDeleted(db, now)).toBe(1);
    expect((await db.session.findMany({ select: { id: true } })).map((x) => x.id)).toEqual(['s']);
    expect(await db.auditLog.count({ where: { action: 'session.delete' } })).toBe(2); // History kept
    expect(await purgeDeleted(db, now)).toBe(0);
  });
});
