/**
 * 5 Dec 2026: Alyssa (Member) was charged 30k. The notes count her at the member price
 * ("total pendapatan 480", "590+480 = 1.070"), and the old import added a −10k "Difference to the
 * notes" line only to cancel that extra 10k. Fix: Alyssa pays the member price and the difference
 * line goes. The session's net and the club balance stay the same.
 *
 * Shows what it would change; saves nothing without --apply. Both changes are logged in the
 * session's History, made by the club's owner. Run after the Phase 2–5 migrations are deployed.
 *   node --env-file=.env scripts/fix-dec5-alyssa.ts [--apply]
 */
import { PrismaClient } from '@prisma/client';
import { formatRupiah } from '../src/lib/format.ts';

const DATE = '2026-12-05';
const apply = process.argv.includes('--apply');
const db = new PrismaClient();

const sessions = await db.session.findMany({
  where: { date: new Date(`${DATE}T00:00:00Z`), deletedAt: null },
  include: {
    club: { select: { name: true, memberPrice: true } },
    attendance: { include: { player: { select: { name: true, type: true, priceOverride: true } } } },
    expenses: true,
    adjustments: true,
  },
});
if (sessions.length !== 1) throw new Error(`Expected one session on ${DATE}, found ${sessions.length}. Nothing changed.`);
const s = sessions[0]!;
const owner = await db.clubOrganizer.findFirstOrThrow({ where: { clubId: s.clubId, role: 'OWNER' }, select: { userId: true } });

const alyssa = s.attendance.filter((a) => a.player.name.toLowerCase() === 'alyssa');
if (alyssa.length !== 1) throw new Error(`Expected one Alyssa on ${DATE}, found ${alyssa.length}. Nothing changed.`);
const entry = alyssa[0]!;
const price = entry.player.priceOverride ?? s.club.memberPrice;
const diff = s.adjustments.filter((j) => j.source === 'legacy' && j.note === 'Difference to the notes' && j.holderId === entry.holderId);

const net = (amount: number, adjustments: typeof s.adjustments) =>
  s.attendance.filter((a) => a.holderId && !a.paidByDeposit).reduce((t, a) => t + (a.id === entry.id ? amount : a.amount), 0) -
  s.expenses.reduce((t, x) => t + x.amount, 0) +
  adjustments.reduce((t, j) => t + j.amount, 0);

console.log(`${s.club.name}, ${DATE}`);
console.log(`  Alyssa (${entry.player.type}): ${formatRupiah(entry.amount)} → ${formatRupiah(price)}`);
for (const d of diff) console.log(`  Remove “${d.note}” ${formatRupiah(d.amount)}`);

if (entry.player.type !== 'MEMBER' || entry.amount !== price + 10_000 || diff.length !== 1 || diff[0]!.amount !== -10_000) {
  console.log('\nThe session doesn’t look as expected (already fixed?). Nothing changed.');
  await db.$disconnect();
  process.exit(apply ? 1 : 0);
}
const before = net(entry.amount, s.adjustments);
const after = net(price, s.adjustments.filter((j) => j.id !== diff[0]!.id));
console.log(`  Net: ${formatRupiah(before)} → ${formatRupiah(after)}${before === after ? ' (unchanged)' : '  ✗ CHANGED'}`);
if (before !== after) throw new Error('The net would change. Nothing changed.');

if (!apply) {
  console.log('\nNothing saved. Add --apply to save.');
} else {
  const d = diff[0]!;
  await db.$transaction([
    db.attendance.update({ where: { id: entry.id }, data: { amount: price } }),
    db.adjustment.delete({ where: { id: d.id } }),
    db.auditLog.create({
      data: { clubId: s.clubId, sessionId: s.id, actorId: owner.userId, action: 'attendance.amount', before: { id: entry.id, amount: entry.amount }, after: { id: entry.id, name: entry.player.name, amount: price } },
    }),
    db.auditLog.create({
      data: { clubId: s.clubId, sessionId: s.id, actorId: owner.userId, action: 'other.delete', before: { ...d, at: d.at.toISOString(), who: undefined } },
    }),
  ]);
  console.log('\nSaved, with both changes in the session’s History.');
}
await db.$disconnect();
