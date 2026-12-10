/**
 * Money out ("uang keluar"): spending from the one club balance, like paying off the house or a fridge.
 * Add, edit and delete; each change writes one audit row and can be undone from the Undo bar.
 */
import type { Db } from './db.ts';
import { MAX_AMOUNT, parseRupiah } from './clubForm.ts';
import { OpError, registerUndo, type Actor, type OpResult } from './sessionOps.ts';
import { formatRupiah } from './format.ts';
import { moneyOutChanges as changes } from './history.ts';

export interface MoneyOutInput {
  amount?: string;
  note?: string;
  /** "2026-12-10" (from <input type="date">). */
  date?: string;
}

export interface MoneyOutData {
  amount: number;
  note: string;
  date: string;
}

/** Checks the form. Pure: tested in test/moneyOut.test.ts. */
export function parseMoneyOutForm(input: MoneyOutInput): { ok: true; data: MoneyOutData } | { ok: false; error: string } {
  const amount = parseRupiah(input.amount ?? '');
  if (amount === null || amount === 0) return { ok: false, error: 'Enter the amount in rupiah, like 2000000.' };
  if (amount > MAX_AMOUNT) return { ok: false, error: 'That amount looks too large.' };
  const note = (input.note ?? '').replace(/\s+/g, ' ').trim();
  if (!note) return { ok: false, error: 'Say what it was for, like “Cicil Uang Rumah”.' };
  if (note.length > 80) return { ok: false, error: 'Keep it under 80 characters.' };
  const date = (input.date ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return { ok: false, error: 'Pick the day it was spent.' };
  return { ok: true, data: { amount, note, date } };
}

const day = (date: string) => new Date(`${date}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const snapshot = (o: { id: string; clubId: string; amount: number; note: string; at: Date; holderId: string | null; source: string | null }) => ({
  id: o.id,
  clubId: o.clubId,
  amount: o.amount,
  note: o.note,
  date: iso(o.at),
  holderId: o.holderId,
  source: o.source,
});

async function ownOutflow(db: Db, actor: Actor, id: string) {
  const row = await db.outflow.findFirst({ where: { id, clubId: actor.clubId } });
  if (!row) throw new OpError('That money out was already removed.');
  return row;
}

export async function addMoneyOut(db: Db, actor: Actor, data: MoneyOutData): Promise<OpResult & { id: string }> {
  const { audit, id } = await db.$transaction(async (tx) => {
    const row = await tx.outflow.create({ data: { clubId: actor.clubId, amount: data.amount, note: data.note, at: day(data.date) }, select: { id: true } });
    const audit = await tx.auditLog.create({
      data: { clubId: actor.clubId, actorId: actor.userId, action: 'moneyout.add', after: { id: row.id, ...data } },
    });
    return { audit, id: row.id };
  });
  return { id, auditId: audit.id, summary: `Added ${data.note} −${formatRupiah(data.amount)}` };
}

export async function editMoneyOut(db: Db, actor: Actor, id: string, data: MoneyOutData): Promise<OpResult> {
  const row = await ownOutflow(db, actor, id);
  const before = snapshot(row);
  if (before.amount === data.amount && before.note === data.note && before.date === data.date) throw new OpError('Nothing changed.');
  const audit = await db.$transaction(async (tx) => {
    await tx.outflow.update({ where: { id }, data: { amount: data.amount, note: data.note, at: day(data.date) } });
    return tx.auditLog.create({ data: { clubId: actor.clubId, actorId: actor.userId, action: 'moneyout.edit', before, after: { id, ...data } } });
  });
  return { auditId: audit.id, summary: `Changed ${data.note}: ${changes(before, data).join(', ')}` };
}

export async function deleteMoneyOut(db: Db, actor: Actor, id: string): Promise<OpResult> {
  const row = await ownOutflow(db, actor, id);
  const audit = await db.$transaction(async (tx) => {
    await tx.outflow.delete({ where: { id } });
    return tx.auditLog.create({ data: { clubId: actor.clubId, actorId: actor.userId, action: 'moneyout.delete', before: snapshot(row) } });
  });
  return { auditId: audit.id, summary: `Removed ${row.note} −${formatRupiah(row.amount)}` };
}

registerUndo('moneyout.add', async (tx, { after }) => {
  await tx.outflow.delete({ where: { id: String(after.id) } });
});

registerUndo('moneyout.edit', async (tx, { before }) => {
  await tx.outflow.update({ where: { id: String(before.id) }, data: { amount: Number(before.amount), note: String(before.note), at: day(String(before.date)) } });
});

registerUndo('moneyout.delete', async (tx, { before }) => {
  const b = before as unknown as ReturnType<typeof snapshot>;
  await tx.outflow.create({ data: { id: b.id, clubId: b.clubId, holderId: b.holderId, amount: b.amount, note: b.note, at: day(b.date), source: b.source } });
});

export interface MoneyOutMonth {
  /** "2026-11" */
  month: string;
  total: number;
  items: { id: string; note: string; date: string; amount: number }[];
}

/** All money out, newest first, grouped by month; the total spent and the first month. */
export async function moneyOutByMonth(db: Db, clubId: string) {
  const rows = await db.outflow.findMany({ where: { clubId }, orderBy: [{ at: 'desc' }, { id: 'desc' }], select: { id: true, note: true, at: true, amount: true } });
  return groupMoneyOut(rows.map((r) => ({ id: r.id, note: r.note, date: iso(r.at), amount: r.amount })));
}

/** Pure part of moneyOutByMonth: rows must be newest first. */
export function groupMoneyOut(rows: MoneyOutMonth['items']) {
  const months: MoneyOutMonth[] = [];
  for (const r of rows) {
    const month = r.date.slice(0, 7);
    let m = months.at(-1);
    if (m?.month !== month) months.push((m = { month, total: 0, items: [] }));
    m.total += r.amount;
    m.items.push(r);
  }
  return { total: months.reduce((a, m) => a + m.total, 0), count: rows.length, since: months.at(-1)?.month ?? null, months };
}

/** Past "what for" texts, most used first, for the form's suggestions. */
export async function moneyOutSuggestions(db: Db, clubId: string, take = 8): Promise<string[]> {
  const rows = await db.outflow.groupBy({ by: ['note'], where: { clubId }, _count: { note: true }, _max: { at: true } });
  return rows
    .sort((a, b) => b._count.note - a._count.note || (b._max.at?.getTime() ?? 0) - (a._max.at?.getTime() ?? 0))
    .slice(0, take)
    .map((r) => r.note);
}
