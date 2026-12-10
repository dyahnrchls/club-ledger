/**
 * Every change an organizer makes to a session, as one database transaction that also writes
 * exactly one AuditLog row. The row's `before` holds what Undo needs to put the change back.
 *
 * The server actions (src/app/sessions/[id]/actions.ts) are thin wrappers around these, so the
 * same code runs in the tests against a real Postgres (test/sessionOps.test.ts, PGlite).
 */
import type { Db } from './db.ts';
import { matchName, normalize } from '../match.ts';
import { priceFor } from '../money.ts';
import { parseReclub } from '../parse/reclub.ts';
import { formatDay } from './format.ts';
import { groupLabel, summary as describeChange, targetLabel } from './history.ts';
import { planRepaste, repasteSummary } from './repaste.ts';
import { newPlayerData } from './guests.ts';
import { amountAfterMove, isPaid, movePatch, type MoveTarget } from './sort.ts';

export interface Actor {
  userId: string;
  clubId: string;
}

/** A problem to show the organizer as is. */
export class OpError extends Error {}

export interface OpResult {
  auditId: string;
  /** One line for the Undo bar, e.g. "Removed Nabila". */
  summary: string;
}

/** How long after a change its Undo still works. The bar shows for ~5 s; this leaves room for a slow phone. */
export const UNDO_WINDOW_MS = 10 * 60_000;

const ENTRY = { id: true, sessionId: true, playerId: true, amount: true, holderId: true, paidByDeposit: true, noShow: true, broughtById: true } as const;

type EntryRow = { id: string; sessionId: string; playerId: string; amount: number; holderId: string | null; paidByDeposit: boolean; noShow: boolean; broughtById: string | null };
type NamedEntry = EntryRow & { name: string };

export async function ownSession(db: Db, actor: Actor, sessionId: string) {
  const s = await db.session.findFirst({ where: { id: sessionId, clubId: actor.clubId, deletedAt: null }, select: { id: true, date: true } });
  if (!s) throw new OpError('This session was deleted or isn’t part of your club.');
  return s;
}

export async function holderNames(db: Db, clubId: string) {
  const holders = await db.holder.findMany({ where: { clubId }, select: { id: true, name: true } });
  const map = new Map(holders.map((h) => [h.id, h.name]));
  return (id: string) => map.get(id);
}

async function clubPrices(db: Db, clubId: string) {
  const club = await db.club.findUniqueOrThrow({ where: { id: clubId }, select: { memberPrice: true, reclubPrice: true } });
  return { MEMBER: club.memberPrice, RECLUB: club.reclubPrice };
}

async function namedEntries(db: Db, sessionId: string, ids: string[]): Promise<NamedEntry[]> {
  const rows = await db.attendance.findMany({ where: { sessionId, id: { in: ids } }, select: { ...ENTRY, player: { select: { name: true } } } });
  // In the order they were picked, so the History reads the way the organizer tapped.
  rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  return rows.map(({ player, ...e }) => ({ ...e, name: player.name }));
}

async function clubPlayerList(db: Db, clubId: string) {
  const rows = await db.player.findMany({ where: { clubId }, select: { id: true, name: true, type: true, priceOverride: true, aliases: { select: { alias: true } } } });
  return rows.map((p) => ({ ...p, aliases: p.aliases.map((a) => a.alias) }));
}

const ctxFor = (holderName: (id: string) => string | undefined) => ({ holderName, entryName: () => undefined });

/** Move players between Not sorted, an account, Paid by deposit and Didn't come. */
export async function moveEntries(db: Db, actor: Actor, sessionId: string, ids: string[], target: MoveTarget): Promise<OpResult> {
  const s = await ownSession(db, actor, sessionId);
  if (ids.length === 0) throw new OpError('Pick at least one player.');
  const holderName = await holderNames(db, actor.clubId);
  if (target.kind === 'holder' && !holderName(target.holderId)) throw new OpError('That account isn’t part of this club.');

  const all = await namedEntries(db, s.id, ids);
  // "Paid, didn't come" only applies to people who paid.
  const entries = target.kind === 'paidNoShow' ? all.filter((e) => isPaid(e)) : all;
  if (entries.length === 0) throw new OpError('Nobody selected has paid yet.');

  // Into "Paid by deposit": no amount. Out of it: their price today.
  const [prices, players] = await Promise.all([
    clubPrices(db, actor.clubId),
    db.player.findMany({ where: { id: { in: entries.map((e) => e.playerId) } }, select: { id: true, name: true, type: true, priceOverride: true } }),
  ]);
  const priceOf = new Map(players.map((p) => [p.id, priceFor(p, prices)]));

  const before = { entries: entries.map(({ id, name, holderId, paidByDeposit, noShow, amount }) => ({ id, name, holderId, paidByDeposit, noShow, amount })) };
  const after = { ids: entries.map((e) => e.id), names: entries.map((e) => e.name), target };
  const audit = await db.$transaction(async (tx) => {
    for (const e of entries) {
      const amount = amountAfterMove({ ...e, price: priceOf.get(e.playerId) }, target);
      await tx.attendance.update({
        where: { id: e.id },
        data: target.kind === 'paidNoShow' ? { noShow: true } : { ...movePatch(target), amount },
      });
    }
    return tx.auditLog.create({ data: { clubId: actor.clubId, sessionId: s.id, actorId: actor.userId, action: 'attendance.move', before, after } });
  });
  return { auditId: audit.id, summary: describeChange({ action: 'attendance.move', before, after }, ctxFor(holderName)) };
}

/** "+ Add player": someone already in the club, or a new player (Reclub price). */
export async function addPlayer(db: Db, actor: Actor, sessionId: string, input: { playerId?: string; name?: string }): Promise<OpResult & { entryId: string }> {
  const s = await ownSession(db, actor, sessionId);
  const prices = await clubPrices(db, actor.clubId);
  let player: { id: string; name: string; type: 'MEMBER' | 'RECLUB'; priceOverride: number | null } | null = null;
  let newPlayer = false;

  if (input.playerId) {
    player = await db.player.findFirst({ where: { id: input.playerId, clubId: actor.clubId }, select: { id: true, name: true, type: true, priceOverride: true } });
    if (!player) throw new OpError('That player isn’t part of this club.');
  } else {
    const name = cleanName(input.name);
    // Typed a name that is already someone's name or spelling: use them, never a second copy.
    const match = matchName(name, await clubPlayerList(db, actor.clubId));
    if (match.kind === 'exact') {
      player = await db.player.findUniqueOrThrow({ where: { id: match.playerId }, select: { id: true, name: true, type: true, priceOverride: true } });
    } else {
      player = { id: '', name, type: 'RECLUB', priceOverride: null };
      newPlayer = true;
    }
  }

  const clash = player.id ? await db.attendance.findFirst({ where: { sessionId: s.id, playerId: player.id }, select: { id: true } }) : null;
  if (clash) throw new OpError(`${player.name} is already in this session.`);

  const amount = priceFor(player, prices);
  const { entry, audit } = await db.$transaction(async (tx) => {
    const playerId = newPlayer ? (await tx.player.create({ data: await newPlayerData(tx, actor.clubId, player.name), select: { id: true } })).id : player.id;
    const entry = await tx.attendance.create({ data: { sessionId: s.id, playerId, amount }, select: ENTRY });
    const after = { entries: [{ ...entry, name: player.name }], newPlayer };
    const audit = await tx.auditLog.create({ data: { clubId: actor.clubId, sessionId: s.id, actorId: actor.userId, action: 'attendance.add', after } });
    return { entry, audit };
  });
  return { auditId: audit.id, entryId: entry.id, summary: `Added ${player.name}` };
}

/** Take players off this session. Undo puts back exactly the same rows. */
export async function removeEntries(db: Db, actor: Actor, sessionId: string, ids: string[]): Promise<OpResult> {
  const s = await ownSession(db, actor, sessionId);
  const entries = await namedEntries(db, s.id, ids);
  if (entries.length === 0) throw new OpError('Pick at least one player.');
  const before = { entries };
  const audit = await db.$transaction(async (tx) => {
    await tx.attendance.deleteMany({ where: { sessionId: s.id, id: { in: entries.map((e) => e.id) } } });
    return tx.auditLog.create({ data: { clubId: actor.clubId, sessionId: s.id, actorId: actor.userId, action: 'attendance.remove', before } });
  });
  return { auditId: audit.id, summary: describeChange({ action: 'attendance.remove', before, after: null }, ctxFor(() => undefined)) };
}

function cleanName(raw: string | undefined): string {
  const name = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!name) throw new OpError('Type a name.');
  if (name.length > 60) throw new OpError('Keep the name under 60 characters.');
  return name;
}

/** Rename a player everywhere. The old spelling is kept as an alias, so imports still match it. */
export async function renamePlayer(db: Db, actor: Actor, playerId: string, rawName: string, sessionId: string | null = null): Promise<OpResult> {
  const name = cleanName(rawName);
  const player = await db.player.findFirst({ where: { id: playerId, clubId: actor.clubId }, select: { id: true, name: true } });
  if (!player) throw new OpError('That player isn’t part of this club.');
  if (name === player.name) throw new OpError('That’s already their name.');
  const others = await db.player.findMany({ where: { clubId: actor.clubId, NOT: { id: player.id } }, select: { name: true } });
  const taken = others.find((o) => normalize(o.name) === normalize(name));
  if (taken) throw new OpError(`There’s already a player called ${taken.name}. Open their page and use Merge with… instead.`);
  if (sessionId) await ownSession(db, actor, sessionId);

  const before = { playerId: player.id, name: player.name };
  const after = { playerId: player.id, name };
  const audit = await db.$transaction(async (tx) => {
    await tx.player.update({ where: { id: player.id }, data: { name } });
    if (normalize(player.name) !== normalize(name)) {
      await tx.playerAlias.createMany({ data: [{ playerId: player.id, alias: player.name }], skipDuplicates: true });
    }
    return tx.auditLog.create({ data: { clubId: actor.clubId, sessionId, actorId: actor.userId, action: 'player.rename', before, after } });
  });
  return { auditId: audit.id, summary: `Renamed ${player.name} to ${name}` };
}

/** "Paste Reclub list again": see src/lib/repaste.ts for the rules. */
export async function repaste(db: Db, actor: Actor, sessionId: string, text: string, now = new Date()): Promise<OpResult> {
  const s = await ownSession(db, actor, sessionId);
  let parsed;
  try {
    parsed = parseReclub(text, now);
  } catch (error) {
    throw new OpError(error instanceof Error ? error.message : 'Couldn’t read the list.');
  }
  const day = s.date.toISOString().slice(0, 10);
  if (parsed.date !== day) throw new OpError(`That list is for ${formatDay(parsed.date)}, but this session is ${formatDay(day)}.`);

  const [current, players, prices] = await Promise.all([
    db.attendance.findMany({ where: { sessionId: s.id }, select: ENTRY }),
    clubPlayerList(db, actor.clubId),
    clubPrices(db, actor.clubId),
  ]);
  const plan = planRepaste(current, parsed.participants.map((p) => p.name), players);
  const removed = await namedEntries(db, s.id, plan.remove);
  const byId = new Map(players.map((p) => [p.id, p]));

  const audit = await db.$transaction(async (tx) => {
    const added: NamedEntry[] = [];
    for (const a of plan.add) {
      const playerId = a.playerId ?? (await tx.player.create({ data: await newPlayerData(tx, actor.clubId, a.name), select: { id: true } })).id;
      const player = byId.get(playerId) ?? { id: playerId, name: a.name, type: 'RECLUB' as const, priceOverride: null };
      const entry = await tx.attendance.create({ data: { sessionId: s.id, playerId, amount: priceFor(player, prices) }, select: ENTRY });
      added.push({ ...entry, name: a.name });
    }
    await tx.attendance.deleteMany({ where: { sessionId: s.id, id: { in: plan.remove } } });
    return tx.auditLog.create({
      data: {
        clubId: actor.clubId,
        sessionId: s.id,
        actorId: actor.userId,
        action: 'session.repaste',
        before: { entries: removed },
        after: { entries: added, check: plan.check },
      },
    });
  });
  return { auditId: audit.id, summary: repasteSummary(plan.add.length, removed.length, plan.check) };
}

/** Soft delete: hidden everywhere, restorable for 30 days, then purged (src/app/api/cron/purge-deleted). */
export async function deleteSession(db: Db, actor: Actor, sessionId: string, now = new Date()): Promise<OpResult> {
  const s = await ownSession(db, actor, sessionId);
  const audit = await db.$transaction(async (tx) => {
    await tx.session.update({ where: { id: s.id }, data: { deletedAt: now } });
    return tx.auditLog.create({ data: { clubId: actor.clubId, sessionId: s.id, actorId: actor.userId, action: 'session.delete' } });
  });
  return { auditId: audit.id, summary: `Deleted the session of ${formatDay(s.date.toISOString())}` };
}

/** Brings a deleted session back (within 30 days). */
export async function restoreSession(db: Db, actor: Actor, sessionId: string): Promise<OpResult> {
  const s = await db.session.findFirst({ where: { id: sessionId, clubId: actor.clubId, NOT: { deletedAt: null } }, select: { id: true, date: true } });
  if (!s) throw new OpError('That session isn’t in Recently deleted any more.');
  const clash = await db.session.findFirst({ where: { clubId: actor.clubId, date: s.date, deletedAt: null }, select: { id: true } });
  if (clash) throw new OpError(`There’s already a session on ${formatDay(s.date.toISOString())}. Delete that one first.`);
  const audit = await db.$transaction(async (tx) => {
    await tx.session.update({ where: { id: s.id }, data: { deletedAt: null } });
    return tx.auditLog.create({ data: { clubId: actor.clubId, sessionId: s.id, actorId: actor.userId, action: 'session.restore' } });
  });
  return { auditId: audit.id, summary: `Restored the session of ${formatDay(s.date.toISOString())}` };
}

export async function setStatus(db: Db, actor: Actor, sessionId: string, status: 'OPEN' | 'CLOSED'): Promise<OpResult> {
  const s = await ownSession(db, actor, sessionId);
  const action = status === 'CLOSED' ? 'session.close' : 'session.reopen';
  const audit = await db.$transaction(async (tx) => {
    await tx.session.update({ where: { id: s.id }, data: { status } });
    return tx.auditLog.create({ data: { clubId: actor.clubId, sessionId: s.id, actorId: actor.userId, action } });
  });
  return { auditId: audit.id, summary: status === 'CLOSED' ? 'Closed the session' : 'Reopened the session' };
}

export async function addExpense(db: Db, actor: Actor, sessionId: string, data: { category: string; amount: number }): Promise<OpResult> {
  const s = await ownSession(db, actor, sessionId);
  const audit = await db.$transaction(async (tx) => {
    const x = await tx.expense.create({ data: { sessionId: s.id, ...data }, select: { id: true, category: true, amount: true } });
    return tx.auditLog.create({ data: { clubId: actor.clubId, sessionId: s.id, actorId: actor.userId, action: 'expense.add', after: x } });
  });
  return { auditId: audit.id, summary: `Added ${data.category}` };
}

export async function deleteExpense(db: Db, actor: Actor, sessionId: string, expenseId: string): Promise<OpResult> {
  const s = await ownSession(db, actor, sessionId);
  const x = await db.expense.findFirst({ where: { id: expenseId, sessionId: s.id } });
  if (!x) throw new OpError('That expense was already removed.');
  const audit = await db.$transaction(async (tx) => {
    await tx.expense.delete({ where: { id: x.id } });
    return tx.auditLog.create({ data: { clubId: actor.clubId, sessionId: s.id, actorId: actor.userId, action: 'expense.delete', before: x } });
  });
  return { auditId: audit.id, summary: `Removed ${x.category}` };
}

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});
const asList = <T>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);
const entryData = (e: NamedEntry): EntryRow => ({
  id: e.id,
  sessionId: e.sessionId,
  playerId: e.playerId,
  amount: e.amount,
  holderId: e.holderId,
  paidByDeposit: e.paidByDeposit,
  noShow: e.noShow,
  broughtById: e.broughtById ?? null,
});

/** The actions Undo can put back. Others (closing, adding money) are undone by doing the opposite. */
export const UNDOABLE = new Set([
  'attendance.move',
  'attendance.add',
  'attendance.remove',
  'session.repaste',
  'session.delete',
  'expense.delete',
  'player.rename',
]);

/** Registered by other modules (other money, money out) for their own actions. */
type Undoer = (tx: Parameters<Parameters<Db['$transaction']>[0]>[0], row: { before: Obj; after: Obj; sessionId: string | null; clubId: string }) => Promise<void>;
const extraUndoers = new Map<string, Undoer>();
export function registerUndo(action: string, undo: Undoer) {
  extraUndoers.set(action, undo);
  UNDOABLE.add(action);
}

/**
 * Undo bar: puts one logged change back and logs that too. Only the change's own club can undo it,
 * only once, and only within UNDO_WINDOW_MS.
 */
export async function undo(db: Db, actor: Actor, auditId: string, now = new Date()): Promise<{ sessionId: string | null; summary: string }> {
  const row = await db.auditLog.findFirst({ where: { id: auditId, clubId: actor.clubId } });
  if (!row || !UNDOABLE.has(row.action)) throw new OpError('That change can’t be undone.');
  if (now.getTime() - row.at.getTime() > UNDO_WINDOW_MS) throw new OpError('Too late to undo that one. Change it back by hand.');
  const done = await db.auditLog.findFirst({ where: { action: 'undo', clubId: actor.clubId, after: { path: ['of'], equals: row.id } }, select: { id: true } });
  if (done) throw new OpError('Already undone.');

  const before = asObj(row.before);
  const after = asObj(row.after);
  const holderName = await holderNames(db, actor.clubId);
  const text = describeChange({ action: row.action, before: row.before, after: row.after }, ctxFor(holderName));

  try {
    await db.$transaction(async (tx) => {
      switch (row.action) {
        case 'attendance.move':
          for (const e of asList<NamedEntry>(before.entries)) {
            await tx.attendance.updateMany({
              where: { id: e.id },
              data: { holderId: e.holderId, paidByDeposit: e.paidByDeposit, noShow: e.noShow, ...(typeof e.amount === 'number' ? { amount: e.amount } : {}) },
            });
          }
          break;
        case 'attendance.add':
          await tx.attendance.deleteMany({ where: { id: { in: asList<NamedEntry>(after.entries).map((e) => e.id) } } });
          break;
        case 'attendance.remove':
          await tx.attendance.createMany({ data: asList<NamedEntry>(before.entries).map(entryData) });
          break;
        case 'session.repaste':
          await tx.attendance.deleteMany({ where: { id: { in: asList<NamedEntry>(after.entries).map((e) => e.id) } } });
          await tx.attendance.createMany({ data: asList<NamedEntry>(before.entries).map(entryData) });
          break;
        case 'session.delete':
          await tx.session.update({ where: { id: row.sessionId! }, data: { deletedAt: null } });
          break;
        case 'expense.delete': {
          const x = before as { id: string; sessionId: string | null; category: string; amount: number; holderId: string | null };
          await tx.expense.create({ data: { id: x.id, sessionId: x.sessionId, category: x.category, amount: x.amount, holderId: x.holderId } });
          break;
        }
        case 'player.rename': {
          const id = String(before.playerId);
          await tx.player.update({ where: { id }, data: { name: String(before.name) } });
          await tx.playerAlias.deleteMany({ where: { playerId: id, alias: String(before.name) } });
          break;
        }
        default:
          await extraUndoers.get(row.action)!(tx, { before, after, sessionId: row.sessionId, clubId: actor.clubId });
      }
      await tx.auditLog.create({
        data: { clubId: actor.clubId, sessionId: row.sessionId, actorId: actor.userId, action: 'undo', after: { of: row.id, action: row.action, summary: text } },
      });
    });
  } catch (error) {
    if (error instanceof OpError) throw error;
    // e.g. the same player was added again meanwhile (unique per session): nothing was changed.
    throw new OpError('Couldn’t undo: something changed since. Nothing was undone.');
  }
  return { sessionId: row.sessionId, summary: `Undone: ${text.charAt(0).toLowerCase()}${text.slice(1)}` };
}

export { groupLabel, targetLabel };
