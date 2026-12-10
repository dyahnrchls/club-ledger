/**
 * Club settings: name, prices, the weekly fixed cost, the weekly target, and the accounts money is
 * kept in. Per-club defaults: prices and the fixed cost apply to new sessions only (old sessions
 * keep their amounts). One audit row per change; Undo registered.
 */
import type { Db } from './db.ts';
import { MAX_AMOUNT, parseRupiah } from './clubForm.ts';
import { settingsChanges } from './history.ts';
import { normalize } from '../match.ts';
import { OpError, registerUndo, type Actor, type OpResult } from './sessionOps.ts';

export interface ClubSettings {
  name: string;
  memberPrice: number;
  reclubPrice: number;
  fixedCostName: string;
  fixedCost: number;
  weeklyTarget: number;
}

export type SettingsField = keyof ClubSettings;
const AMOUNTS = ['memberPrice', 'reclubPrice', 'fixedCost', 'weeklyTarget'] as const;

const clean = (raw: string | undefined) => (raw ?? '').replace(/\s+/g, ' ').trim();

/** Checks the Settings form; every problem at once, per field. Pure: tested in test/settings.test.ts. */
export function parseSettingsForm(
  input: Partial<Record<SettingsField, string>>,
): { ok: true; data: ClubSettings } | { ok: false; errors: Partial<Record<SettingsField, string>> } {
  const errors: Partial<Record<SettingsField, string>> = {};
  const name = clean(input.name);
  if (!name) errors.name = 'Give your club a name.';
  else if (name.length > 60) errors.name = 'Keep the name under 60 characters.';
  const fixedCostName = clean(input.fixedCostName);
  if (!fixedCostName) errors.fixedCostName = 'Say what it is, like GOR or Court.';
  else if (fixedCostName.length > 30) errors.fixedCostName = 'Keep it under 30 characters.';

  const amounts = {} as Record<(typeof AMOUNTS)[number], number>;
  for (const field of AMOUNTS) {
    const value = parseRupiah(input[field] ?? '');
    if (value === null) errors[field] = 'Enter an amount in rupiah, like 20000.';
    else if (value > MAX_AMOUNT) errors[field] = 'That amount looks too large.';
    else amounts[field] = value;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, data: { name, fixedCostName, ...amounts } };
}

export async function updateSettings(db: Db, actor: Actor, data: ClubSettings): Promise<OpResult> {
  const club = await db.club.findUniqueOrThrow({ where: { id: actor.clubId } });
  const changed = (Object.keys(data) as SettingsField[]).filter((f) => club[f] !== data[f]);
  if (changed.length === 0) throw new OpError('Nothing changed.');
  const before = Object.fromEntries(changed.map((f) => [f, club[f]])) as Partial<ClubSettings>;
  const after = Object.fromEntries(changed.map((f) => [f, data[f]])) as Partial<ClubSettings>;
  const audit = await db.$transaction(async (tx) => {
    await tx.club.update({ where: { id: club.id }, data: after });
    return tx.auditLog.create({ data: { clubId: club.id, actorId: actor.userId, action: 'club.settings', before, after } });
  });
  const newSessions = changed.some((f) => f !== 'name' && f !== 'weeklyTarget') ? ' (new sessions only)' : '';
  return { auditId: audit.id, summary: `Changed ${settingsChanges(before, after)}${newSessions}` };
}

function holderName(raw: string): string {
  const name = clean(raw);
  if (!name) throw new OpError('Type a name for the account.');
  if (name.length > 40) throw new OpError('Keep it under 40 characters.');
  return name;
}

async function assertFree(db: Db, clubId: string, name: string, except?: string) {
  const holders = await db.holder.findMany({ where: { clubId }, select: { id: true, name: true } });
  if (holders.some((h) => h.id !== except && normalize(h.name) === normalize(name))) throw new OpError(`There’s already an account called ${name}.`);
}

/** Another place money is kept: an organizer's own account ("Rio · transfer") or a cash box. */
export async function addHolder(db: Db, actor: Actor, raw: string, kind: 'ORGANIZER' | 'CASH' = 'ORGANIZER'): Promise<OpResult & { id: string }> {
  const name = holderName(raw);
  await assertFree(db, actor.clubId, name);
  const { audit, id } = await db.$transaction(async (tx) => {
    const h = await tx.holder.create({ data: { clubId: actor.clubId, name, kind }, select: { id: true } });
    const audit = await tx.auditLog.create({ data: { clubId: actor.clubId, actorId: actor.userId, action: 'holder.add', after: { id: h.id, name, kind } } });
    return { audit, id: h.id };
  });
  return { id, auditId: audit.id, summary: `Added the account ${name}` };
}

/** Renaming keeps every payment where it is: it's the same account. */
export async function renameHolder(db: Db, actor: Actor, id: string, raw: string): Promise<OpResult> {
  const name = holderName(raw);
  const holder = await db.holder.findFirst({ where: { id, clubId: actor.clubId } });
  if (!holder) throw new OpError('That account isn’t part of this club.');
  if (holder.name === name) throw new OpError('That’s already its name.');
  await assertFree(db, actor.clubId, name, id);
  const audit = await db.$transaction(async (tx) => {
    await tx.holder.update({ where: { id }, data: { name } });
    return tx.auditLog.create({ data: { clubId: actor.clubId, actorId: actor.userId, action: 'holder.rename', before: { id, name: holder.name }, after: { id, name } } });
  });
  return { auditId: audit.id, summary: `Renamed the account ${holder.name} to ${name}` };
}

registerUndo('club.settings', async (tx, { before, clubId }) => {
  // Only the fields this change touched go back.
  await tx.club.update({ where: { id: clubId }, data: before as Partial<ClubSettings> });
});

registerUndo('holder.add', async (tx, { after }) => {
  // Only while nothing was paid into it yet; otherwise the delete fails and nothing is undone.
  await tx.holder.delete({ where: { id: String(after.id) } });
});

registerUndo('holder.rename', async (tx, { before }) => {
  await tx.holder.update({ where: { id: String(before.id) }, data: { name: String(before.name) } });
});
