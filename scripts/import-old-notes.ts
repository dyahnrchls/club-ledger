/**
 * One-time import of the old weekly notes into a club.
 *
 *   node --env-file=.env scripts/import-old-notes.ts data/old-notes.txt data/old-notes-config.json
 *   ... add --write to save. Without it, nothing is saved: it prints what it would do.
 *
 * The config (see src/lib/legacyImport.ts, LegacyConfig) says which list heading is which account,
 * how unheaded lists are read, and the players' names. Prices and court cost come from the club.
 */
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { parseLegacyNotes } from '../src/parse/legacyNotes.ts';
import { planLegacyImport, type LegacyConfig } from '../src/lib/legacyImport.ts';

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
  courtCost: club.gorCost,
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

// ---- Write ----
if (!write) {
  console.log('\nNothing saved. Add --write to save.');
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
        expenses: { createMany: { data: s.expenses.map((x) => ({ category: x.category, amount: x.amount, holderId: hid(x.holder) })) } },
        topups: {
          createMany: {
            data: s.topups.map((t) => ({
              playerId: pid(t.player),
              holderId: hid(t.holder),
              amount: t.amount,
              paidAt: new Date(`${s.date}T00:00:00Z`),
            })),
          },
        },
        auditLogs: { create: { actorId: owner.userId, action: 'session.import.legacy', after: { notes: s.notes } } },
      },
    });
    process.stdout.write('.');
  }
  console.log(`\nSaved ${plan.sessions.length} sessions and ${missing.length} new players to ${club.name}.`);
}
await prisma.$disconnect();
