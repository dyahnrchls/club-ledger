/**
 * Phase 5, players: price changes don't touch old sessions, merge keeps attendance counts
 * (and Undo splits them again), and "+1" guests aren't counted as players.
 */
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/lib/db.ts';
import { guestOf, mergePlayers, newPlayerData, parseOwnPrice, priceTag, setOwnPrice, setPlayerType } from '../src/lib/playerOps.ts';
import { addPlayer, undo } from '../src/lib/sessionOps.ts';
import { attendanceCounts, clubPlayerCounts } from '../src/lib/players.ts';
import { summary } from '../src/lib/history.ts';
import { applyMigrations, migrationNames, testDb } from './helpers/pglite.ts';

let db: Db;
let close: () => Promise<void>;
const actor = { userId: 'u', clubId: 'club' };
const ctx = { holderName: () => undefined, entryName: () => undefined };

beforeAll(async () => {
  ({ db, close } = await testDb());
  await db.user.create({ data: { id: 'u', email: 'u@example.com', name: 'Dyah', googleId: 'g' } });
  await db.club.createMany({ data: [{ id: 'club', name: 'Club' }, { id: 'other', name: 'Other' }] });
}, 60_000);

afterAll(async () => close?.());

beforeEach(async () => {
  await db.auditLog.deleteMany();
  await db.attendance.deleteMany();
  await db.session.deleteMany();
  await db.playerAlias.deleteMany();
  await db.player.updateMany({ data: { guestOfId: null } });
  await db.player.deleteMany();
  await db.player.createMany({
    data: [
      { id: 'alyssa', clubId: 'club', name: 'Alyssa', type: 'MEMBER' },
      { id: 'bismo', clubId: 'club', name: 'Bismo', type: 'RECLUB' },
      { id: 'bang', clubId: 'club', name: 'Bang Bismo', type: 'RECLUB' },
      { id: 'aufa', clubId: 'club', name: 'Aufa', type: 'RECLUB' },
      { id: 'aufa1', clubId: 'club', name: 'Aufa +1', type: 'RECLUB', guestOfId: 'aufa' },
      { id: 'stranger', clubId: 'other', name: 'Stranger', type: 'RECLUB' },
    ],
  });
  await db.playerAlias.create({ data: { playerId: 'bang', alias: 'bg bismo' } });
  const weeks = ['2026-11-07', '2026-11-14', '2026-11-21', '2026-11-28', '2026-12-05'];
  await db.session.createMany({ data: weeks.map((d, i) => ({ id: `w${i + 1}`, clubId: 'club', date: new Date(d), createdById: 'u' })) });
  await db.attendance.createMany({
    data: [
      { id: 'a1', sessionId: 'w1', playerId: 'alyssa', amount: 20_000 },
      { id: 'b1', sessionId: 'w1', playerId: 'bismo', amount: 30_000 },
      { id: 'b2', sessionId: 'w2', playerId: 'bismo', amount: 30_000 },
      { id: 'g3', sessionId: 'w3', playerId: 'bang', amount: 30_000 },
      { id: 'g4', sessionId: 'w4', playerId: 'bang', amount: 30_000 },
      { id: 'g5', sessionId: 'w4', playerId: 'aufa1', amount: 30_000, broughtById: 'bang' },
      { id: 'u4', sessionId: 'w4', playerId: 'aufa', amount: 30_000 },
    ],
  });
});

describe('prices', () => {
  it('a price change doesn’t touch old sessions; new sessions use it; Undo puts it back', async () => {
    const t = await setPlayerType(db, actor, 'alyssa', 'RECLUB');
    expect(t.summary).toBe('Alyssa is now Reclub · 30k');
    const p = await setOwnPrice(db, actor, 'alyssa', 25_000);
    expect(p.summary).toBe('Alyssa’s own price: 25k');
    expect(await db.attendance.findUnique({ where: { id: 'a1' } })).toMatchObject({ amount: 20_000 });

    const { entryId } = await addPlayer(db, actor, 'w5', { playerId: 'alyssa' });
    expect(await db.attendance.findUnique({ where: { id: entryId } })).toMatchObject({ amount: 25_000 });

    await undo(db, actor, p.auditId);
    await undo(db, actor, t.auditId);
    expect(await db.player.findUnique({ where: { id: 'alyssa' } })).toMatchObject({ type: 'MEMBER', priceOverride: null });
    // Undo of a price is a player change: old and new session amounts stay as charged.
    expect(await db.attendance.findUnique({ where: { id: 'a1' } })).toMatchObject({ amount: 20_000 });
    expect(await db.attendance.findUnique({ where: { id: entryId } })).toMatchObject({ amount: 25_000 });
  });

  it('use the normal price again; the tag; checks', async () => {
    await setOwnPrice(db, actor, 'bismo', 25_000);
    const back = await setOwnPrice(db, actor, 'bismo', null);
    expect(back.summary).toBe('Bismo pays the normal price again: 30k');
    await expect(setOwnPrice(db, actor, 'bismo', null)).rejects.toThrow('That’s already their price.');
    await expect(setOwnPrice(db, actor, 'bismo', -5)).rejects.toThrow('Enter the price');
    await expect(setPlayerType(db, actor, 'bismo', 'RECLUB')).rejects.toThrow('Bismo is already Reclub.');
    await expect(setPlayerType(db, actor, 'bismo', 'VIP')).rejects.toThrow('Pick Member or Reclub.');
    await expect(setPlayerType(db, actor, 'stranger', 'MEMBER')).rejects.toThrow('isn’t part of this club');
    await setOwnPrice(db, actor, 'aufa', 27_500);
    expect((await setPlayerType(db, actor, 'aufa', 'MEMBER')).summary).toBe('Aufa is now Member · 20k (their own price 27.5k still applies)');

    const prices = { MEMBER: 20_000, RECLUB: 30_000 };
    expect(priceTag({ type: 'MEMBER', priceOverride: null }, prices)).toBe('Member · 20k');
    expect(priceTag({ type: 'RECLUB', priceOverride: null }, prices)).toBe('Reclub · 30k');
    expect(priceTag({ type: 'RECLUB', priceOverride: 25_000 }, prices)).toBe('Own price · 25k');
    expect(parseOwnPrice('')).toEqual({ ok: true, price: null });
    expect(parseOwnPrice('25k')).toEqual({ ok: true, price: 25_000 });
    expect(parseOwnPrice('0').ok).toBe(false);
    expect(parseOwnPrice('999999999').ok).toBe(false);

    const rows = await db.auditLog.findMany({ orderBy: { at: 'asc' } });
    expect(rows.map((r) => summary(r, ctx))).toEqual([
      'Set Bismo’s own price to 25k',
      'Set Bismo back to the normal price',
      'Set Aufa’s own price to 27.5k',
      'Made Aufa a Member',
    ]);
  });
});

describe('merge', () => {
  it('keeps attendance counts and the old name as an alias; Undo splits them again', async () => {
    const before = await attendanceCounts('club', db);
    expect(before.get('bismo')?.sessions).toBe(2);
    expect(before.get('bang')?.sessions).toBe(2);

    const r = await mergePlayers(db, actor, 'bismo', 'bang');
    expect(r.summary).toBe('Merged Bang Bismo into Bismo');
    const after = await attendanceCounts('club', db);
    expect(after.get('bismo')).toEqual({ sessions: 4, firstSeen: '2026-11-07', lastSeen: '2026-11-28' });
    expect(after.has('bang')).toBe(false);
    expect((await db.playerAlias.findMany({ where: { playerId: 'bismo' } })).map((a) => a.alias).sort()).toEqual(['Bang Bismo', 'bg bismo']);
    expect(await db.attendance.findUnique({ where: { id: 'g5' } })).toMatchObject({ broughtById: 'bismo' });
    expect(summary((await db.auditLog.findFirstOrThrow({ where: { action: 'player.merge' } })) as never, ctx)).toBe('Merged Bang Bismo into Bismo');

    await undo(db, actor, r.auditId);
    expect(await attendanceCounts('club', db)).toEqual(before);
    expect(await db.player.findUnique({ where: { id: 'bang' }, include: { aliases: true } })).toMatchObject({ name: 'Bang Bismo', aliases: [{ alias: 'bg bismo' }] });
    expect(await db.playerAlias.findMany({ where: { playerId: 'bismo' } })).toEqual([]);
    expect(await db.attendance.findUnique({ where: { id: 'g5' } })).toMatchObject({ broughtById: 'bang' });
  });

  it('moves guests to the kept player; refuses two people from the same session', async () => {
    await db.player.create({ data: { id: 'aufa2', clubId: 'club', name: 'aufa', type: 'RECLUB' } });
    await db.player.create({ data: { id: 'aufa2g', clubId: 'club', name: 'aufa +2', type: 'RECLUB', guestOfId: 'aufa2' } });
    await mergePlayers(db, actor, 'aufa', 'aufa2');
    expect(await db.player.findUnique({ where: { id: 'aufa2g' } })).toMatchObject({ guestOfId: 'aufa' });

    await expect(mergePlayers(db, actor, 'aufa', 'aufa1')).rejects.toThrow('Aufa and Aufa +1 both played on Sat, 28 Nov, so they look like two people. Nothing was merged.');
    await expect(mergePlayers(db, actor, 'aufa', 'aufa')).rejects.toThrow('Pick a different player.');
    await expect(mergePlayers(db, actor, 'aufa', 'stranger')).rejects.toThrow('isn’t part of this club');
  });
});

describe('+1 guests', () => {
  it('reads "Name +N"', () => {
    expect(guestOf('Aufa +2')).toEqual({ host: 'Aufa', count: 2 });
    expect(guestOf('Ammar+1')).toEqual({ host: 'Ammar', count: 1 });
    expect(guestOf(' Dio + 1 ')).toEqual({ host: 'Dio', count: 1 });
    expect(guestOf('Aufa')).toBeNull();
    expect(guestOf('+1')).toBeNull();
    expect(guestOf('Aufa +0')).toBeNull();
  });

  it('aren’t counted as players; a new "X +1" is attached to X', async () => {
    expect((await clubPlayerCounts('club', db)).map((p) => p.name)).not.toContain('Aufa +1');
    expect((await clubPlayerCounts('club', db, { guests: true })).map((p) => p.name)).toContain('Aufa +1');
    expect(await newPlayerData(db, 'club', 'aufa +3')).toEqual({ clubId: 'club', name: 'aufa +3', type: 'RECLUB', guestOfId: 'aufa' });
    expect((await newPlayerData(db, 'club', 'Nobody +1')).guestOfId).toBeNull();
    expect((await newPlayerData(db, 'club', 'Aufa', 'MEMBER')).guestOfId).toBeNull();

    // From the session page too: adding "Alyssa +1" makes a guest of Alyssa.
    const { entryId } = await addPlayer(db, actor, 'w5', { name: 'Alyssa +1' });
    const entry = await db.attendance.findUniqueOrThrow({ where: { id: entryId }, include: { player: true } });
    expect(entry.player).toMatchObject({ name: 'Alyssa +1', guestOfId: 'alyssa' });
  });

  it('the migration attaches existing "X +N" players to X', async () => {
    const pg = new PGlite();
    const all = migrationNames();
    const at = all.indexOf('20261211130000_player_guests');
    await applyMigrations(pg, all.slice(0, at));
    await pg.exec(`
      INSERT INTO "Club" ("id", "name") VALUES ('c', 'Club'), ('d', 'Other');
      INSERT INTO "Player" ("id", "clubId", "name", "type") VALUES
        ('aufa', 'c', 'Aufa', 'RECLUB'), ('aufa1', 'c', 'Aufa +1', 'RECLUB'), ('aufa2', 'c', 'aufa+2', 'RECLUB'),
        ('lone', 'c', 'Sellyn +1', 'RECLUB'), ('far', 'd', 'Aufa +1', 'RECLUB');
    `);
    await applyMigrations(pg, all.slice(at));
    const rows = (await pg.query<{ id: string; guestOfId: string | null }>(`SELECT "id", "guestOfId" FROM "Player" ORDER BY "id"`)).rows;
    expect(rows).toEqual([
      { id: 'aufa', guestOfId: null },
      { id: 'aufa1', guestOfId: 'aufa' },
      { id: 'aufa2', guestOfId: 'aufa' },
      { id: 'far', guestOfId: null },
      { id: 'lone', guestOfId: null },
    ]);
    await pg.close();
  });
});
