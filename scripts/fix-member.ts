/**
 * For a Member the old-notes import took for Reclub (their lines never had an amount written):
 * makes them a Member, charges the member price in their imported sessions, and moves the same
 * amount into each session's "Difference to the notes" line. Every session's net and the club
 * balance stay the same. Sessions made in the app are left alone.
 *
 * Shows what it would change; saves nothing without --apply. Every change is logged in History,
 * made by the club's owner.
 *   node --env-file=.env scripts/fix-member.ts Sulthan [--apply]
 */
import { PrismaClient } from '@prisma/client';
import { formatRupiah } from '../src/lib/format.ts';
import { DIFFERENCE_NOTE } from '../src/lib/legacyMoney.ts';

const name = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!name) throw new Error('Say who: scripts/fix-member.ts <name> [--apply]');
const apply = process.argv.includes('--apply');
const db = new PrismaClient();

const players = await db.player.findMany({
  where: { name: { equals: name, mode: 'insensitive' } },
  include: { club: { select: { name: true, memberPrice: true, reclubPrice: true } } },
});
if (players.length !== 1) throw new Error(`Expected one player called ${name}, found ${players.length}. Nothing changed.`);
const player = players[0]!;
if (player.priceOverride !== null) throw new Error(`${player.name} has their own price. Nothing changed.`);
const { memberPrice, reclubPrice } = player.club;
const owner = await db.clubOrganizer.findFirstOrThrow({ where: { clubId: player.clubId, role: 'OWNER' }, select: { userId: true } });

// Only imported sessions, and only fees that came in as money at the Reclub price.
const entries = await db.attendance.findMany({
  where: {
    playerId: player.id,
    amount: reclubPrice,
    paidByDeposit: false,
    holderId: { not: null },
    session: { deletedAt: null, auditLogs: { some: { action: 'session.import.legacy' } } },
  },
  include: { session: { include: { adjustments: { where: { source: 'legacy' } } } } },
  orderBy: { session: { date: 'asc' } },
});

// The account the notes' differences are kept on, for a week that has no line yet.
const anyDiff = await db.adjustment.findFirst({ where: { source: 'legacy', holder: { clubId: player.clubId } }, select: { holderId: true } });

console.log(`${player.club.name}: ${player.name}`);
console.log(`  Type: ${player.type} → MEMBER`);

const extra = reclubPrice - memberPrice;
const changes = entries.map((e) => {
  const lines = e.session.adjustments.filter((j) => j.note.startsWith(DIFFERENCE_NOTE));
  const date = e.session.date.toISOString().slice(0, 10);
  if (lines.length > 1) throw new Error(`${date} has ${lines.length} difference lines. Nothing changed.`);
  const old = lines[0] ?? null;
  const amount = (old?.amount ?? 0) + extra;
  console.log(`  ${date}  fee ${formatRupiah(e.amount)} → ${formatRupiah(memberPrice)} · difference ${formatRupiah(old?.amount ?? 0)} → ${formatRupiah(amount)}`);
  return { entry: e, old, amount };
});

if (!apply) {
  console.log('\nNothing saved. Add --apply to save.');
} else {
  const log = (action: string, before?: object, after?: object, sessionId?: string) =>
    db.auditLog.create({ data: { clubId: player.clubId, sessionId, actorId: owner.userId, action, before, after } });
  const row = <T extends { at: Date }>(j: T) => ({ ...j, at: j.at.toISOString() });

  const work = [];
  if (player.type !== 'MEMBER') {
    work.push(
      db.player.update({ where: { id: player.id }, data: { type: 'MEMBER' } }),
      log('player.type', { playerId: player.id, name: player.name, type: player.type }, { playerId: player.id, name: player.name, type: 'MEMBER' }),
    );
  }
  for (const { entry, old, amount } of changes) {
    const s = entry.session;
    work.push(
      db.attendance.update({ where: { id: entry.id }, data: { amount: memberPrice } }),
      log('attendance.amount', { id: entry.id, amount: entry.amount }, { id: entry.id, name: player.name, amount: memberPrice }, s.id),
    );
    if (old) {
      work.push(log('other.delete', row(old), undefined, s.id));
      if (amount === 0) work.push(db.adjustment.delete({ where: { id: old.id } }));
      else {
        work.push(db.adjustment.update({ where: { id: old.id }, data: { amount } }), log('other.add', undefined, row({ ...old, amount }), s.id));
      }
    } else {
      const data = { holderId: anyDiff!.holderId, amount, note: DIFFERENCE_NOTE, at: s.date, sessionId: s.id, source: 'legacy' };
      work.push(db.adjustment.create({ data }), log('other.add', undefined, row(data), s.id));
    }
  }
  await db.$transaction(work);
  console.log('\nSaved, with every change in History.');
}
await db.$disconnect();
