'use server';

import { newPlayerData } from '../../lib/guests.ts';
import { redirect } from 'next/navigation';
import { auth } from '../../auth.ts';
import { prisma } from '../../lib/db.ts';
import { currentClub } from '../../lib/club.ts';
import { clubPlayers } from '../../lib/clubPlayers.ts';
import { formatDay } from '../../lib/format.ts';
import { buildImport, resolveImport, type Answers } from '../../lib/importPlan.ts';
import { priceFor } from '../../money.ts';
import { depositsByPlayer } from '../../lib/ledger.ts';
import { playersWithDeposit } from '../../lib/deposit.ts';
import { parseReclub } from '../../parse/reclub.ts';

export interface ImportState {
  error?: string;
}

function readAnswers(raw: FormDataEntryValue | null): Answers {
  try {
    const parsed: unknown = JSON.parse(String(raw ?? '{}'));
    return parsed && typeof parsed === 'object' ? (parsed as Answers) : {};
  } catch {
    return {};
  }
}

export async function importSession(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const session = await auth();
  if (!session) redirect('/');
  const club = await currentClub(session.user.id);
  if (!club) redirect('/setup');

  // Read the paste again here: the browser's preview is never trusted for saving.
  let parsed;
  try {
    parsed = parseReclub(String(formData.get('text') ?? ''));
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Couldn’t read the list.' };
  }

  const players = await clubPlayers(club.id);
  const { rows } = buildImport(parsed.participants, players);
  if (rows.length === 0) return { error: 'No players found in the list.' };

  const result = resolveImport(rows, readAnswers(formData.get('answers')));
  if (!result.ok) return { error: result.error };

  const date = new Date(`${parsed.date}T00:00:00Z`);
  const clash = await prisma.session.findFirst({ where: { clubId: club.id, date, deletedAt: null }, select: { id: true } });
  if (clash) return { error: `There’s already a session on ${formatDay(parsed.date)}. Open it from Home.` };

  const prices = { MEMBER: club.memberPrice, RECLUB: club.reclubPrice };
  const byId = new Map(players.map((p) => [p.id, p]));
  // Anyone whose last deposit still has weeks left goes straight to "Paid by deposit"; the rest start unsorted.
  const { deposits, usedDates } = await depositsByPlayer(club.id);
  const withDeposit = playersWithDeposit(deposits, usedDates, (id) => (byId.get(id) ? priceFor(byId.get(id)!, prices) : prices.RECLUB));
  let sessionId: string;

  try {
    sessionId = await prisma.$transaction(
      async (tx) => {
        const ids: string[] = [];
        const amounts: number[] = [];
        for (const row of result.rows) {
          if (row.playerId) {
            const player = byId.get(row.playerId)!;
            ids[row.index] = player.id;
            amounts[row.index] = priceFor(player, prices);
            if (row.addAlias) {
              await tx.playerAlias.createMany({ data: [{ playerId: player.id, alias: row.name }], skipDuplicates: true });
            }
          } else {
            const type = row.newType ?? 'RECLUB';
            const created = await tx.player.create({ data: await newPlayerData(tx, club.id, row.name, type), select: { id: true } });
            ids[row.index] = created.id;
            amounts[row.index] = priceFor({ id: created.id, name: row.name, type }, prices);
          }
        }

        const fromDeposit = new Set(result.rows.filter((row) => withDeposit.has(ids[row.index]!)).map((row) => row.index));

        const created = await tx.session.create({
          data: {
            clubId: club.id,
            date,
            time: parsed.time,
            venue: parsed.venue,
            createdById: session.user.id,
            attendance: {
              create: result.rows.map((row) => ({
                playerId: ids[row.index]!,
                // Paid by deposit adds nothing today: the deposit was counted when it was paid.
                amount: fromDeposit.has(row.index) ? 0 : amounts[row.index]!,
                paidByDeposit: fromDeposit.has(row.index),
              })),
            },
            // The weekly fixed cost goes in straight away, from the club balance.
            expenses: club.fixedCost > 0 ? { create: { category: club.fixedCostName, amount: club.fixedCost } } : undefined,
          },
          select: { id: true },
        });

        await tx.auditLog.create({
          data: {
            clubId: club.id,
            sessionId: created.id,
            actorId: session.user.id,
            action: 'session.import',
            after: { title: parsed.title, players: result.rows.length, paidByDeposit: fromDeposit.size },
          },
        });
        return created.id;
      },
      { timeout: 20_000 },
    );
  } catch (error) {
    console.error('importSession failed', error);
    return { error: 'Couldn’t save the session. Check your connection and try again.' };
  }

  redirect(`/sessions/${sessionId}`);
}
