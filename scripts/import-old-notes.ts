/**
 * One-time import of the old weekly notes into a club.
 *
 *   node --env-file=.env scripts/import-old-notes.ts data/old-notes.txt data/old-notes-config.json
 *   ... add --write to save. Without it, nothing is saved: it prints what it would do.
 *
 * The config (see src/lib/legacyImport.ts, LegacyConfig) says which list heading is which account,
 * how unheaded lists are read, and the players' names. Prices and court cost come from the club.
 *
 * Lines with a big amount (2× the player's price or more) or a note about a deposit are never
 * guessed: the report lists them, and you answer each in the config's "paymentChoices"
 * ("topup", "topup+today" or "payment"). --write refuses while any is unanswered.
 */
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { parseLegacyNotes } from '../src/parse/legacyNotes.ts';
import { pendingLines, planLedger, planLegacyImport, type LegacyConfig } from '../src/lib/legacyImport.ts';

const [notesFile = 'data/old-notes.txt', configFile = 'data/old-notes-config.json'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const write = process.argv.includes('--write');
const prisma = new PrismaClient();

const owner = await prisma.clubOrganizer.findFirst({ where: { role: 'OWNER' }, include: { club: true } });
if (!owner) throw new Error('Create your club in the app first.');
const club = owner.club;

const raw = JSON.parse(readFileSync(configFile, 'utf8')) as Omit<LegacyConfig, 'prices' | 'courtCost'>;
const config: LegacyConfig = {
  ...raw,
  holders: Object.fromEntries(Object.entries(raw.holders).map(([k, v]) => [k === 'CASH' ? 'CASH' : k, v])),
  prices: { MEMBER: club.memberPrice, RECLUB: club.reclubPrice },
  courtCost: club.fixedCost,
};
const headings = Object.keys(config.holders).filter((k) => k !== 'CASH');
const plan = planLegacyImport(parseLegacyNotes(readFileSync(notesFile, 'utf8'), { holders: headings }), config);

// ---- Report ----
const k = (n: number) => `${n / 1000}k`;
for (const s of plan.sessions) {
  const byHolder = new Map<string, number>();
  for (const e of s.entries) if (e.holder && !e.noShow) byHolder.set(e.holder, (byHolder.get(e.holder) ?? 0) + e.amount);
  for (const e of s.entries) if (e.holder && e.noShow) byHolder.set(e.holder, (byHolder.get(e.holder) ?? 0) + e.amount);
  const collected = [...byHolder.values()].reduce((a, b) => a + b, 0);
  const expenses = s.expenses.reduce((a, x) => a + x.amount, 0);
  const deposit = s.entries.filter((e) => e.deposit).reduce((a, e) => a + e.amount, 0);
  const unpaid = s.entries.filter((e) => !e.holder && !e.deposit && !e.noShow).map((e) => e.player);
  console.log(
    `${s.date}  ${String(s.entries.length).padStart(2)} players  ` +
      [...byHolder].map(([h, n]) => `${h.replace(' · transfer', '')} ${k(n)}`).join(' · ') +
      `  = ${k(collected)} − ${k(expenses)} → net ${k(collected - expenses)}` +
      (deposit ? `  (+${k(deposit)} from deposit)` : '') +
      (s.topups.length ? `  top-ups: ${s.topups.map((t) => `${t.player} ${k(t.amount)}`).join(', ')}` : '') +
      (unpaid.length ? `  unpaid: ${unpaid.join(', ')}` : ''),
  );
  for (const n of s.notes) console.log(`             · ${n}`);
}
for (const s of plan.skipped) console.log(`${s.date}  skipped: ${s.reason}`);
const members = plan.players.filter((p) => p.type === 'MEMBER').map((p) => p.name);
console.log(`\n${plan.sessions.length} sessions, ${plan.players.length} players (${members.length} members: ${members.join(', ')})`);

// ---- Lines that need your answer ----
if (plan.flagged.length) {
  console.log(`\nBig amounts and deposit notes (${plan.flagged.length}):`);
  for (const f of plan.flagged) {
    const why = f.reason === 'amount' ? `${f.amount! / f.price}× the ${k(f.price)} price` : 'note mentions a deposit';
    const answer = f.choice ? `→ ${f.choice}` : `NEEDS AN ANSWER${f.suggested ? ` (likely ${f.suggested})` : ''}`;
    console.log(`  ${f.date}  "${f.line}"  ${why}  ${answer}`);
  }
}
for (const u of plan.unusedChoices) console.log(`  paymentChoices ${u.date} "${u.line}" matches no flagged line: check the spelling`);

const pending = pendingLines(plan);
if (pending.length) {
  const snippet: Record<string, Record<string, string>> = {};
  for (const f of pending) (snippet[f.date] ??= {})[f.line] = f.suggested ?? 'topup | topup+today | payment';
  console.log(`\n${pending.length} line${pending.length > 1 ? 's' : ''} left out until answered. Add to ${configFile}:`);
  console.log(JSON.stringify({ paymentChoices: snippet }, null, 2));
}

// ---- Write ----
if (!write) {
  console.log('\nNothing saved. Add --write to save.');
} else if (pending.length) {
  throw new Error(`Answer the ${pending.length} flagged line${pending.length > 1 ? 's' : ''} above first. Nothing saved.`);
} else {
  const existing = await prisma.session.count({ where: { clubId: club.id, date: { in: plan.sessions.map((s) => new Date(`${s.date}T00:00:00Z`)) } } });
  if (existing > 0) throw new Error(`${existing} of these dates already have a session. Nothing saved.`);

  const holderIds = new Map<string, string>();
  for (const name of new Set(Object.values(config.holders))) {
    const h = (await prisma.holder.findFirst({ where: { clubId: club.id, name } })) ?? (await prisma.holder.create({ data: { clubId: club.id, name } }));
    holderIds.set(name, h.id);
  }
  const hid = (name: string) => holderIds.get(name) ?? (() => { throw new Error(`Unknown account ${name}`); })();

  const known = new Map((await prisma.player.findMany({ where: { clubId: club.id } })).map((p) => [p.name.toLowerCase(), p.id]));
  const missing = plan.players.filter((p) => !known.has(p.name.toLowerCase()));
  await prisma.player.createMany({ data: missing.map((p) => ({ clubId: club.id, name: p.name, type: p.type })) });
  const playerIds = new Map((await prisma.player.findMany({ where: { clubId: club.id } })).map((p) => [p.name.toLowerCase(), p.id]));
  const pid = (name: string) => playerIds.get(name.toLowerCase())!;

  for (const s of plan.sessions) {
    await prisma.session.create({
      data: {
        clubId: club.id,
        date: new Date(`${s.date}T00:00:00Z`),
        status: 'CLOSED',
        createdById: owner.userId,
        attendance: {
          createMany: {
            data: s.entries.map((e) => ({
              playerId: pid(e.player),
              amount: e.amount,
              holderId: e.holder ? hid(e.holder) : null,
              paidByDeposit: e.deposit,
              noShow: e.noShow,
            })),
          },
        },
        // Expenses come from the one club balance: no account.
        expenses: { createMany: { data: s.expenses.map((x) => ({ category: x.category, amount: x.amount })) } },
        // Deposits and organizers' chip-ins are other money, counted once in this session.
        adjustments: {
          createMany: {
            data: [
              ...s.chipIns.map((c) => ({
                kind: 'CHIP_IN' as const,
                holderId: hid(c.holder),
                amount: c.amount,
                note: 'Chip in',
                at: new Date(`${s.date}T00:00:00Z`),
                source: 'legacy-chipin',
              })),
              ...s.topups.map((t) => ({
              kind: 'DEPOSIT' as const,
              playerId: pid(t.player),
              holderId: hid(t.holder),
              amount: t.amount,
              note: 'Deposit',
              at: new Date(`${s.date}T00:00:00Z`),
              source: 'legacy-deposit', // not 'legacy': sync-old-money.ts replaces those
              })),
            ],
          },
        },
        auditLogs: { create: { clubId: club.id, actorId: owner.userId, action: 'session.import.legacy', after: { notes: s.notes } } },
      },
    });
    process.stdout.write('.');
  }
  console.log(`\nSaved ${plan.sessions.length} sessions and ${missing.length} new players to ${club.name}.`);
}
await prisma.$disconnect();
