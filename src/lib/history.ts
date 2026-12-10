/**
 * The session's History, in plain words, from its AuditLog rows:
 *   "Dyah moved Nabila from Not sorted to Dyah · transfer"
 * Pure, so every wording is tested (test/history.test.ts).
 */
import { formatDay, formatK, formatRupiah } from './format.ts';

export interface AuditRow {
  id: string;
  action: string;
  before: unknown;
  after: unknown;
  /** ISO timestamp. */
  at: string;
  actorName: string;
}

export interface HistoryContext {
  /** Holder id → its name, e.g. "Dyah · transfer". */
  holderName: (id: string) => string | undefined;
  /** Attendance id → player name, for entries written before names were logged. */
  entryName: (id: string) => string | undefined;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);

/** ["Nabila"] → "Nabila"; 2 → "A and B"; 3 → "A, B and C"; more → "A, B and 3 others". */
export function nameList(names: string[]): string {
  if (names.length === 0) return 'nobody';
  if (names.length === 1) return names[0]!;
  if (names.length <= 3) return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} others`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Where a move sent players, as the sort board names it. */
export function targetLabel(target: unknown, holderName: HistoryContext['holderName']): string {
  const t = obj(target);
  switch (t.kind) {
    case 'holder':
      return holderName(str(t.holderId) ?? '') ?? 'an account';
    case 'deposit':
      return 'Paid by deposit';
    case 'unsorted':
      return 'Not sorted';
    case 'absent':
      return 'Didn’t come';
    case 'paidNoShow':
      return 'Paid, didn’t come';
    default:
      return 'somewhere else';
  }
}

/** Which group an entry was in, from its saved fields. */
export function groupLabel(
  e: { holderId?: string | null; paidByDeposit?: boolean; noShow?: boolean },
  holderName: HistoryContext['holderName'],
): string {
  if (e.paidByDeposit) return 'Paid by deposit';
  if (e.holderId) return holderName(e.holderId) ?? 'an account';
  return e.noShow ? 'Didn’t come' : 'Not sorted';
}

const entryNames = (list: unknown, ctx: HistoryContext) =>
  arr(list).map((e) => str(obj(e).name) ?? ctx.entryName(str(obj(e).id) ?? '') ?? 'a player');

/** One sentence without the actor, e.g. "moved Nabila from Not sorted to Dyah · transfer". */
function what(row: AuditRow, ctx: HistoryContext): string {
  const before = obj(row.before);
  const after = obj(row.after);
  switch (row.action) {
    case 'session.import':
      return `imported ${plural(num(after.players) ?? 0, 'player')} from Reclub`;
    case 'session.import.legacy':
      return 'brought this week in from the old notes';
    case 'session.close':
      return 'closed the session';
    case 'session.reopen':
      return 'reopened the session';
    case 'session.delete':
      return 'deleted the session';
    case 'session.restore':
      return 'restored the session';
    case 'session.repaste': {
      const added = entryNames(after.entries, ctx);
      const removed = entryNames(before.entries, ctx);
      const parts = [added.length && `added ${nameList(added)}`, removed.length && `removed ${nameList(removed)}`].filter(Boolean);
      return `pasted the Reclub list again${parts.length ? `: ${parts.join(', ')}` : ', nothing changed'}`;
    }
    case 'attendance.move': {
      const ids = arr(after.ids).map((id) => str(id) ?? '');
      const names = arr(after.names).length ? arr(after.names).map((n) => str(n) ?? 'a player') : ids.map((id) => ctx.entryName(id) ?? 'a player');
      const to = targetLabel(after.target, ctx.holderName);
      const from = [...new Set(arr(before.entries).map((e) => groupLabel(obj(e) as never, ctx.holderName)))];
      const auto = after.auto === true ? ' (deposit, by itself)' : '';
      return from.length === 1 ? `moved ${nameList(names)} from ${from[0]} to ${to}${auto}` : `moved ${nameList(names)} to ${to}${auto}`;
    }
    case 'attendance.add': {
      const names = entryNames(after.entries, ctx);
      return `added ${nameList(names)}${after.newPlayer === true ? ' as a new player' : ''}`;
    }
    case 'attendance.remove':
      return `removed ${nameList(entryNames(before.entries, ctx))}`;
    case 'attendance.amount':
      return `changed ${str(after.name) ?? 'a player'}’s amount from ${formatRupiah(num(before.amount) ?? 0)} to ${formatRupiah(num(after.amount) ?? 0)}`;
    case 'player.rename':
      return `renamed ${str(before.name) ?? 'a player'} to ${str(after.name) ?? 'someone'}`;
    case 'player.type':
      return `made ${str(after.name) ?? 'a player'} ${after.type === 'MEMBER' ? 'a Member' : 'Reclub'}`;
    case 'player.price':
      return num(after.priceOverride) === undefined
        ? `set ${str(after.name) ?? 'a player'} back to the normal price`
        : `set ${str(after.name) ?? 'a player'}’s own price to ${formatK(num(after.priceOverride)!)}`;
    case 'player.merge':
      return `merged ${str(after.removed) ?? str(before.name) ?? 'a player'} into ${str(after.name) ?? 'a player'}`;
    case 'expense.add':
      return `added ${str(after.category) ?? 'an expense'} −${formatRupiah(num(after.amount) ?? 0)}`;
    case 'expense.delete':
      return `removed ${str(before.category) ?? 'an expense'} −${formatRupiah(num(before.amount) ?? 0)}`;
    case 'other.add':
      return `added ${otherLabel(after)} ${signed(num(after.amount) ?? 0)}`;
    case 'other.delete':
      return `removed ${otherLabel(before)} ${signed(num(before.amount) ?? 0)}`;
    case 'chipin.add':
      return `added a chip in: ${arr(after.rows)
        .map((r) => `${str(obj(r).who) ?? 'someone'} ${formatRupiah(num(obj(r).amount) ?? 0)}`)
        .join(', ')}`;
    case 'moneyout.add':
      return `added money out: ${str(after.note) ?? 'something'} −${formatRupiah(num(after.amount) ?? 0)}`;
    case 'moneyout.edit':
      return `changed money out ${str(before.note) ?? ''}: ${moneyOutChanges(before as never, after as never).join(', ')}`;
    case 'moneyout.delete':
      return `removed money out: ${str(before.note) ?? 'something'} −${formatRupiah(num(before.amount) ?? 0)}`;
    case 'deposit.topup':
      return `added a deposit ${formatRupiah(num(after.amount) ?? 0)}`;
    case 'club.settings':
      return `changed the club’s ${settingsChanges(before, after)}`;
    case 'holder.add':
      return `added the account ${str(after.name) ?? ''}`;
    case 'holder.rename':
      return `renamed the account ${str(before.name) ?? ''} to ${str(after.name) ?? ''}`;
    case 'undo':
      return `undid: ${str(after.summary) ?? 'a change'}`;
    default:
      return row.action.replace(/[._]/g, ' ');
  }
}

const signed = (n: number) => `${n < 0 ? '−' : '+'}${formatRupiah(Math.abs(n))}`;

function otherLabel(v: Obj): string {
  const who = str(v.who);
  switch (v.kind) {
    case 'DEPOSIT':
      return `a deposit${who ? ` from ${who}` : ''}`;
    case 'CHIP_IN':
      return `a chip in${who ? ` from ${who}` : ''}`;
    default:
      return `“${str(v.note) ?? 'other money'}”`;
  }
}

/** "Dyah moved Nabila from Not sorted to Dyah · transfer". */
export function describe(row: AuditRow, ctx: HistoryContext): string {
  return `${row.actorName} ${what(row, ctx)}`;
}

/** The same sentence for an Undo bar: no actor, first letter capital. */
export function summary(row: Omit<AuditRow, 'actorName' | 'at' | 'id'>, ctx: HistoryContext): string {
  const text = what({ ...row, id: '', at: '', actorName: '' }, ctx);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const JAKARTA = 'Asia/Jakarta';

/** "Sat, 5 Dec · 09:42", in the club's time zone. */
export function historyTime(iso: string, timeZone = JAKARTA): string {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return `${formatDay(day)} · ${time}`;
}

/** Initials for the round badge: "Dyah Nurcahyani" → "DN", "Alyssa" → "AL". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return (words[0]![0]! + words[1]![0]!).toUpperCase();
}

/** "amount Rp 1.000.000 → Rp 2.000.000", for the summary and History. */
export function moneyOutChanges(before: { note?: string; amount?: number; date?: string }, after: { note?: string; amount?: number; date?: string }): string[] {
  const out: string[] = [];
  if (before.note !== after.note) out.push(`“${before.note ?? ''}” → “${after.note ?? ''}”`);
  if (before.amount !== after.amount) out.push(`${formatRupiah(before.amount ?? 0)} → ${formatRupiah(after.amount ?? 0)}`);
  if (before.date !== after.date) out.push(`${formatDay(before.date ?? '')} → ${formatDay(after.date ?? '')}`);
  return out;
}

const SETTING_LABELS: Record<string, string> = {
  name: 'name',
  memberPrice: 'Member price',
  reclubPrice: 'Reclub price',
  fixedCostName: 'weekly cost name',
  fixedCost: 'weekly cost',
  weeklyTarget: 'weekly target',
};
const showSetting = (field: string, v: unknown) => (typeof v === 'number' ? (field === 'weeklyTarget' ? formatRupiah(v) : formatK(v)) : `“${String(v)}”`);

/** "Member price 20k → 25k, weekly target Rp 500.000 → Rp 450.000". */
export function settingsChanges(before: Record<string, unknown>, after: Record<string, unknown>): string {
  return Object.keys(after)
    .filter((f) => before[f] !== after[f])
    .map((f) => `${SETTING_LABELS[f] ?? f} ${showSetting(f, before[f])} → ${showSetting(f, after[f])}`)
    .join(', ');
}
