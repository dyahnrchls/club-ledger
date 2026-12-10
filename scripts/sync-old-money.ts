/**
 * Pass 2 of the old-notes import: makes the club's money match the notes.
 *
 *   node --env-file=.env scripts/sync-old-money.ts data/old-notes-money.json          (report only)
 *   node --env-file=.env scripts/sync-old-money.ts data/old-notes-money.json --write  (save)
 *
 * Safe to run again: everything it saved before (marked source "legacy") is replaced.
 */
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { planMoneySync, DIFFERENCE_NOTE, type MoneyConfig } from '../src/lib/legacyMoney.ts';
import { toMoneySession } from '../src/lib/sort.ts';
import { summarizeSession } from '../src/money.ts';
import { formatRupiah } from '../src/lib/format.ts';

const configFile = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'data/old-notes-money.json';
const write = process.argv.includes('--write');
const SOURCE = 'legacy';
const prisma = new PrismaClient();

const config = JSON.parse(readFileSync(configFile, 'utf8')) as MoneyConfig & { holder: string; openingDate: string };
const owner = await prisma.clubOrganizer.findFirst({ where: { role: 'OWNER' }, include: { club: true } });
if (!owner) throw new Error('No club yet.');
const holder = await prisma.holder.findFirst({ where: { clubId: owner.clubId, name: config.holder } });
if (!holder) throw new Error(`No account called "${config.holder}".`);

const sessions = await prisma.session.findMany({
  where: { clubId: owner.clubId, deletedAt: null },
  orderBy: { date: 'asc' },
  include: {
    attendance: true,
    expenses: true,
    adjustments: { where: { NOT: { source: SOURCE } } },
  },
});
const weeks = sessions.map((s) => {
  const date = s.date.toISOString().slice(0, 10);
  const money = toMoneySession(s.id, date, s.attendance, s.expenses, null, s.adjustments);
  // Deposits are other money of their session now, so they're already in the net.
  return { id: s.id, date, net: summarizeSession(money).net, topups: 0 };
});

const plan = planMoneySync(weeks, config);
const rp = (n: number) => (n < 0 ? '−' : '+') + formatRupiah(Math.abs(n)).replace('Rp ', 'Rp ');

console.log('Weekly differences (app → notes):');
for (const c of plan.corrections) console.log(`  ${c.date}  ${rp(c.amount).padStart(14)}  ${c.note}`);
console.log(`  ${weeks.length - plan.corrections.length - plan.untargeted.length} weeks already match.`);
if (plan.untargeted.length) console.log(`  No figure in the notes for: ${plan.untargeted.join(', ')}`);
if (plan.missing.length) console.log(`  In the config but no session: ${plan.missing.join(', ')}`);
console.log(`\nMoney out: ${config.outflows.length} items, ${formatRupiah(config.outflows.reduce((a, o) => a + o.amount, 0))}`);
console.log(`Opening balance on ${config.openingDate}: ${formatRupiah(plan.opening)}`);
console.log('\nKas in the notes vs the app:');
for (const c of plan.checkpoints) {
  const ok = c.app === c.notes ? 'match' : `off by ${rp(c.app - c.notes)}`;
  console.log(`  ${c.date}  notes ${formatRupiah(c.notes).padStart(14)}  app ${formatRupiah(c.app).padStart(14)}  ${ok}${c.note ? `  (${c.note})` : ''}`);
}

if (!write) {
  console.log('\nNothing saved. Add --write to save.');
} else {
  const idByDate = new Map(weeks.map((w) => [w.date, w.id]));
  await prisma.$transaction([
    prisma.adjustment.deleteMany({ where: { source: SOURCE, holder: { clubId: owner.clubId } } }),
    prisma.outflow.deleteMany({ where: { source: SOURCE, holder: { clubId: owner.clubId } } }),
    prisma.adjustment.createMany({
      data: [
        ...plan.corrections.map((c) => ({
          holderId: holder.id,
          amount: c.amount,
          note: c.note === DIFFERENCE_NOTE ? c.note : `${DIFFERENCE_NOTE}: ${c.note}`,
          at: new Date(`${c.date}T00:00:00Z`),
          sessionId: idByDate.get(c.date)!,
          source: SOURCE,
        })),
        { holderId: holder.id, amount: plan.opening, note: 'Opening balance', at: new Date(`${config.openingDate}T00:00:00Z`), source: SOURCE },
      ],
    }),
    prisma.outflow.createMany({
      data: config.outflows.map((o) => ({
        holderId: holder.id,
        amount: o.amount,
        note: o.note,
        at: new Date(`${o.date}T00:00:00Z`),
        source: SOURCE,
      })),
    }),
  ]);
  console.log(`\nSaved ${plan.corrections.length} weekly differences, ${config.outflows.length} money-out items and the opening balance.`);
}
await prisma.$disconnect();
