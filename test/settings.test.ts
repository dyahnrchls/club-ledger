/**
 * Phase 7, club settings: per-club prices, weekly fixed cost and target, accounts. New sessions use
 * them; old sessions keep their amounts. Every change is logged and can be undone.
 */
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/lib/db.ts';
import { addHolder, parseSettingsForm, renameHolder, updateSettings, type ClubSettings } from '../src/lib/settings.ts';
import { addPlayer, undo } from '../src/lib/sessionOps.ts';
import { summary } from '../src/lib/history.ts';
import { defaultExpenses } from '../src/money.ts';
import { applyMigrations, migrationNames, testDb } from './helpers/pglite.ts';

let db: Db;
let close: () => Promise<void>;
const actor = { userId: 'u', clubId: 'club' };
const ctx = { holderName: () => undefined, entryName: () => undefined };
const DEFAULTS: ClubSettings = { name: 'Basket', memberPrice: 20_000, reclubPrice: 30_000, fixedCostName: 'GOR', fixedCost: 110_000, weeklyTarget: 500_000 };

beforeAll(async () => {
  ({ db, close } = await testDb());
  await db.user.create({ data: { id: 'u', email: 'u@example.com', name: 'Dyah', googleId: 'g' } });
}, 60_000);

afterAll(async () => close?.());

beforeEach(async () => {
  await db.auditLog.deleteMany();
  await db.attendance.deleteMany();
  await db.session.deleteMany();
  await db.player.deleteMany();
  await db.holder.deleteMany();
  await db.club.deleteMany();
  await db.club.createMany({ data: [{ id: 'club', ...DEFAULTS }, { id: 'other', name: 'Other' }] });
  await db.holder.createMany({
    data: [
      { id: 'dy', clubId: 'club', name: 'Dyah · transfer' },
      { id: 'cash', clubId: 'club', name: 'Cash', kind: 'CASH' },
      { id: 'x', clubId: 'other', name: 'Rio · transfer' },
    ],
  });
  await db.player.create({ data: { id: 'tia', clubId: 'club', name: 'Tia', type: 'MEMBER' } });
  await db.session.createMany({
    data: [
      { id: 'old', clubId: 'club', date: new Date('2026-12-05'), createdById: 'u' },
      { id: 'new', clubId: 'club', date: new Date('2026-12-12'), createdById: 'u' },
    ],
  });
  await db.attendance.create({ data: { id: 'a1', sessionId: 'old', playerId: 'tia', amount: 20_000 } });
});

const form = (over: Partial<Record<keyof ClubSettings, string>> = {}) => {
  const r = parseSettingsForm({ name: 'Basket', memberPrice: '20000', reclubPrice: '30000', fixedCostName: 'GOR', fixedCost: '110000', weeklyTarget: '500000', ...over });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.data;
};

describe('settings form', () => {
  it('reads every field and reports every problem at once', () => {
    expect(form({ memberPrice: '25k', weeklyTarget: 'Rp 450.000', fixedCostName: '  Court  rent ' })).toEqual({
      ...DEFAULTS,
      memberPrice: 25_000,
      weeklyTarget: 450_000,
      fixedCostName: 'Court rent',
    });
    expect(parseSettingsForm({ name: ' ', memberPrice: 'x', reclubPrice: '999999999', fixedCostName: '', fixedCost: '', weeklyTarget: '0' })).toEqual({
      ok: false,
      errors: {
        name: 'Give your club a name.',
        fixedCostName: 'Say what it is, like GOR or Court.',
        memberPrice: 'Enter an amount in rupiah, like 20000.',
        reclubPrice: 'That amount looks too large.',
        fixedCost: 'Enter an amount in rupiah, like 20000.',
      },
    });
    const long = parseSettingsForm({ name: 'x'.repeat(61), fixedCostName: 'y'.repeat(31) });
    expect(long.ok === false && [long.errors.name, long.errors.fixedCostName]).toEqual(['Keep the name under 60 characters.', 'Keep it under 30 characters.']);
  });
});

describe('club settings', () => {
  it('new prices are for new sessions only; Undo puts the old ones back', async () => {
    const r = await updateSettings(db, actor, form({ memberPrice: '25000', weeklyTarget: '450000' }));
    expect(r.summary).toBe('Changed Member price 20k → 25k, weekly target Rp 500.000 → Rp 450.000 (new sessions only)');
    const { entryId } = await addPlayer(db, actor, 'new', { playerId: 'tia' });
    expect(await db.attendance.findUnique({ where: { id: entryId } })).toMatchObject({ amount: 25_000 });
    expect(await db.attendance.findUnique({ where: { id: 'a1' } })).toMatchObject({ amount: 20_000 });

    expect(summary((await db.auditLog.findFirstOrThrow({ where: { action: 'club.settings' } })) as never, ctx)).toBe(
      'Changed the club’s Member price 20k → 25k, weekly target Rp 500.000 → Rp 450.000',
    );
    await undo(db, actor, r.auditId);
    expect(await db.club.findUnique({ where: { id: 'club' } })).toMatchObject(DEFAULTS);
    expect(await db.club.findUnique({ where: { id: 'other' } })).toMatchObject({ name: 'Other', memberPrice: 20_000 });
  });

  it('renaming the club or the fixed cost; nothing changed is an error', async () => {
    const r = await updateSettings(db, actor, form({ name: 'Basket Sabtu', fixedCostName: 'Court' }));
    expect(r.summary).toBe('Changed name “Basket” → “Basket Sabtu”, weekly cost name “GOR” → “Court” (new sessions only)');
    expect((await updateSettings(db, actor, form({ name: 'Basket Sabtu 2', fixedCostName: 'Court' }))).summary).toBe('Changed name “Basket Sabtu” → “Basket Sabtu 2”');
    await expect(updateSettings(db, actor, form({ name: 'Basket Sabtu 2', fixedCostName: 'Court' }))).rejects.toThrow('Nothing changed.');
    expect(defaultExpenses('dy', { name: 'Court', amount: 90_000 })).toEqual([{ category: 'Court', amount: 90_000, paidFrom: 'dy' }]);
    expect(defaultExpenses('dy')).toEqual([{ category: 'GOR', amount: 110_000, paidFrom: 'dy' }]);
  });
});

describe('accounts', () => {
  it('add and rename, with Undo; names are unique per club', async () => {
    const added = await addHolder(db, actor, '  Rio · transfer ');
    expect(added.summary).toBe('Added the account Rio · transfer');
    expect(await db.holder.findUnique({ where: { id: added.id } })).toMatchObject({ clubId: 'club', kind: 'ORGANIZER' });
    await expect(addHolder(db, actor, 'cash')).rejects.toThrow('There’s already an account called cash.');
    await expect(addHolder(db, actor, ' ')).rejects.toThrow('Type a name for the account.');
    await expect(addHolder(db, actor, 'x'.repeat(41))).rejects.toThrow('Keep it under 40 characters.');

    const renamed = await renameHolder(db, actor, 'dy', 'Dyah · BCA');
    expect(renamed.summary).toBe('Renamed the account Dyah · transfer to Dyah · BCA');
    await expect(renameHolder(db, actor, 'dy', 'Dyah · BCA')).rejects.toThrow('That’s already its name.');
    await expect(renameHolder(db, actor, 'dy', 'Rio · transfer')).rejects.toThrow('There’s already an account called Rio · transfer.');
    await expect(renameHolder(db, actor, 'x', 'Mine')).rejects.toThrow('That account isn’t part of this club.');

    const rows = await db.auditLog.findMany({ orderBy: { at: 'asc' } });
    expect(rows.map((r) => summary(r as never, ctx))).toEqual(['Added the account Rio · transfer', 'Renamed the account Dyah · transfer to Dyah · BCA']);
    await undo(db, actor, renamed.auditId);
    await undo(db, actor, added.auditId);
    expect((await db.holder.findMany({ where: { clubId: 'club' }, orderBy: { id: 'asc' } })).map((h) => h.name)).toEqual(['Cash', 'Dyah · transfer']);
  });

  it('the migration marks "Cash" accounts as the cash box and names the fixed cost GOR', async () => {
    const pg = new PGlite();
    const all = migrationNames();
    const at = all.indexOf('20261211140000_club_settings');
    await applyMigrations(pg, all.slice(0, at));
    await pg.exec(`
      INSERT INTO "Club" ("id", "name", "gorCost") VALUES ('c', 'Club', 120000);
      INSERT INTO "Holder" VALUES ('h1', 'c', 'Dyah · transfer'), ('h2', 'c', 'Cash');
    `);
    await applyMigrations(pg, all.slice(at));
    expect((await pg.query(`SELECT "id", "kind" FROM "Holder" ORDER BY "id"`)).rows).toEqual([
      { id: 'h1', kind: 'ORGANIZER' },
      { id: 'h2', kind: 'CASH' },
    ]);
    expect((await pg.query(`SELECT "fixedCostName", "gorCost" FROM "Club"`)).rows).toEqual([{ fixedCostName: 'GOR', gorCost: 120000 }]);
    await pg.close();
  });
});
