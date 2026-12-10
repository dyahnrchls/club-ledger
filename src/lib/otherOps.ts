/**
 * Other money on a session: "+ Deposit", "+ Chip in", "+ Other". Each is counted once, as income
 * of that session (an Other line can also be negative). One audit row per change; Undo registered.
 */
import type { Db } from './db.ts';
import { MAX_AMOUNT, parseRupiah } from './clubForm.ts';
import { holderNames, OpError, ownSession, registerUndo, type Actor, type OpResult } from './sessionOps.ts';
import { formatRupiah } from './format.ts';
import { isPaid } from './sort.ts';
import type { OtherMoneyKind } from '../money.ts';

export interface OtherInput {
  kind?: string;
  amount?: string;
  /** Who received it. For a chip in: the organizer chipping in (their own account). */
  holderId?: string;
  /** Deposit: the player who paid. */
  playerId?: string;
  /** Deposit: optional number of weeks. */
  weeks?: string;
  /** Other: what it was. */
  note?: string;
}

export interface OtherData {
  kind: OtherMoneyKind;
  amount: number;
  holderId: string;
  playerId: string | null;
  weeks: number | null;
  note: string;
}

const KINDS: OtherMoneyKind[] = ['DEPOSIT', 'CHIP_IN', 'OTHER'];

/** "-10000", "−10k" → −10000. Only "Other" lines may be negative (money out of a session). */
function parseSigned(raw: string): number | null {
  const text = raw.trim().replace(/^[−–]/, '-');
  const negative = text.startsWith('-');
  const value = parseRupiah(negative ? text.slice(1).trim() : text);
  return value === null ? null : negative ? -value : value;
}

/** Checks the form. Pure: tested in test/otherMoney.test.ts. */
export function parseOtherForm(input: OtherInput): { ok: true; data: OtherData } | { ok: false; error: string } {
  const kind = KINDS.find((k) => k === input.kind);
  if (!kind) return { ok: false, error: 'Pick Deposit, Chip in or Other.' };
  const amount = parseSigned(input.amount ?? '');
  if (amount === null || amount === 0) return { ok: false, error: 'Enter the amount in rupiah, like 120000.' };
  if (Math.abs(amount) > MAX_AMOUNT) return { ok: false, error: 'That amount looks too large.' };
  if (amount < 0 && kind !== 'OTHER') return { ok: false, error: 'A deposit or chip in is money in: enter it without a minus.' };
  const holderId = (input.holderId ?? '').trim();
  if (!holderId) return { ok: false, error: kind === 'CHIP_IN' ? 'Pick who is chipping in.' : 'Pick who received the money.' };

  if (kind === 'DEPOSIT') {
    const playerId = (input.playerId ?? '').trim();
    if (!playerId) return { ok: false, error: 'Pick who paid the deposit.' };
    let weeks: number | null = null;
    if (input.weeks?.trim()) {
      weeks = Number(input.weeks.trim());
      if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) return { ok: false, error: 'Weeks: a whole number from 1 to 52, or leave it empty.' };
    }
    return { ok: true, data: { kind, amount, holderId, playerId, weeks, note: 'Deposit' } };
  }
  if (kind === 'CHIP_IN') return { ok: true, data: { kind, amount, holderId, playerId: null, weeks: null, note: 'Chip in' } };

  const note = (input.note ?? '').replace(/\s+/g, ' ').trim();
  if (!note) return { ok: false, error: 'Say what it was, like “Sponsor” or “Ball money”.' };
  if (note.length > 60) return { ok: false, error: 'Keep it under 60 characters.' };
  return { ok: true, data: { kind, amount, holderId, playerId: null, weeks: null, note } };
}

const shortHolder = (name: string | undefined) => (name ?? 'someone').replace(/\s*·\s*transfer$/i, '');

/**
 * Adds one line of other money. A deposit from someone still in Not sorted today also moves them
 * to "Paid by deposit" (their fee today is part of the deposit), in the same logged change.
 */
export async function addOther(db: Db, actor: Actor, sessionId: string, data: OtherData): Promise<OpResult> {
  const s = await ownSession(db, actor, sessionId);
  const holderName = await holderNames(db, actor.clubId);
  if (!holderName(data.holderId)) throw new OpError('That account isn’t part of this club.');
  let who = data.kind === 'CHIP_IN' ? shortHolder(holderName(data.holderId)) : undefined;
  let moved: { id: string; holderId: string | null; paidByDeposit: boolean; noShow: boolean; amount: number }[] = [];

  if (data.kind === 'DEPOSIT') {
    const player = await db.player.findFirst({ where: { id: data.playerId!, clubId: actor.clubId }, select: { id: true, name: true } });
    if (!player) throw new OpError('That player isn’t part of this club.');
    who = player.name;
    const entry = await db.attendance.findFirst({
      where: { sessionId: s.id, playerId: player.id },
      select: { id: true, holderId: true, paidByDeposit: true, noShow: true, amount: true },
    });
    if (entry && !isPaid(entry) && !entry.noShow) moved = [entry];
  }

  const audit = await db.$transaction(async (tx) => {
    const row = await tx.adjustment.create({ data: { ...data, sessionId: s.id }, select: { id: true } });
    for (const m of moved) await tx.attendance.update({ where: { id: m.id }, data: { paidByDeposit: true, holderId: null, amount: 0 } });
    return tx.auditLog.create({
      data: {
        clubId: actor.clubId,
        sessionId: s.id,
        actorId: actor.userId,
        action: 'other.add',
        before: { moved },
        after: { id: row.id, kind: data.kind, amount: data.amount, note: data.note, who, weeks: data.weeks },
      },
    });
  });
  const label = data.kind === 'DEPOSIT' ? `Deposit from ${who}` : data.kind === 'CHIP_IN' ? `Chip in from ${who}` : data.note;
  return { auditId: audit.id, summary: `Added ${label} ${formatRupiah(data.amount)}${moved.length ? ` · ${who} is paid by deposit today` : ''}` };
}

export async function deleteOther(db: Db, actor: Actor, sessionId: string, id: string): Promise<OpResult> {
  const s = await ownSession(db, actor, sessionId);
  const row = await db.adjustment.findFirst({ where: { id, sessionId: s.id }, include: { player: { select: { name: true } }, holder: { select: { name: true } } } });
  if (!row) throw new OpError('That line was already removed.');
  const { player, holder, ...data } = row;
  const who = row.kind === 'DEPOSIT' ? player?.name : row.kind === 'CHIP_IN' ? shortHolder(holder.name) : undefined;
  const audit = await db.$transaction(async (tx) => {
    await tx.adjustment.delete({ where: { id: row.id } });
    return tx.auditLog.create({
      data: { clubId: actor.clubId, sessionId: s.id, actorId: actor.userId, action: 'other.delete', before: { ...data, at: data.at.toISOString(), who } },
    });
  });
  return { auditId: audit.id, summary: `Removed ${row.kind === 'OTHER' ? row.note : `${row.kind === 'DEPOSIT' ? 'deposit' : 'chip in'} from ${who}`}` };
}

registerUndo('other.add', async (tx, { before, after }) => {
  await tx.adjustment.delete({ where: { id: String(after.id) } });
  for (const m of (before.moved as { id: string; holderId: string | null; paidByDeposit: boolean; noShow: boolean; amount: number }[]) ?? []) {
    await tx.attendance.update({ where: { id: m.id }, data: { holderId: m.holderId, paidByDeposit: m.paidByDeposit, noShow: m.noShow, amount: m.amount } });
  }
});

registerUndo('other.delete', async (tx, { before }) => {
  const b = before as unknown as Omit<OtherData, 'kind'> & { id: string; kind: OtherMoneyKind; at: string; sessionId: string | null; source: string | null };
  await tx.adjustment.create({
    data: { id: b.id, kind: b.kind, amount: b.amount, holderId: b.holderId, playerId: b.playerId, weeks: b.weeks, note: b.note, at: new Date(b.at), sessionId: b.sessionId, source: b.source },
  });
});

/**
 * "Chip in to reach the target": one line per organizer (by their own account), all in one
 * logged change so one Undo takes them all back.
 */
export async function addChipIns(db: Db, actor: Actor, sessionId: string, rows: { holderId: string; amount: number }[]): Promise<OpResult> {
  const s = await ownSession(db, actor, sessionId);
  if (rows.length === 0) throw new OpError('Enter an amount for at least one organizer.');
  const holderName = await holderNames(db, actor.clubId);
  for (const r of rows) {
    if (!holderName(r.holderId)) throw new OpError('That account isn’t part of this club.');
    if (!Number.isInteger(r.amount) || r.amount <= 0 || r.amount > MAX_AMOUNT) throw new OpError('Chip in amounts are whole rupiah, more than 0.');
  }
  const named = rows.map((r) => ({ ...r, who: shortHolder(holderName(r.holderId)) }));
  const audit = await db.$transaction(async (tx) => {
    const ids: string[] = [];
    for (const r of rows) {
      const row = await tx.adjustment.create({ data: { kind: 'CHIP_IN', holderId: r.holderId, amount: r.amount, note: 'Chip in', sessionId: s.id }, select: { id: true } });
      ids.push(row.id);
    }
    return tx.auditLog.create({ data: { clubId: actor.clubId, sessionId: s.id, actorId: actor.userId, action: 'chipin.add', after: { ids, rows: named } } });
  });
  return { auditId: audit.id, summary: `Chip in: ${named.map((r) => `${r.who} ${formatRupiah(r.amount)}`).join(', ')}` };
}

registerUndo('chipin.add', async (tx, { after }) => {
  await tx.adjustment.deleteMany({ where: { id: { in: (after.ids as string[]) ?? [] } } });
});
