import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { auth } from '../../../auth.ts';
import { prisma } from '../../../lib/db.ts';
import { currentClub } from '../../../lib/club.ts';
import { formatDay } from '../../../lib/format.ts';
import { priceFor } from '../../../money.ts';
import { timed } from '../../../lib/perf.ts';
import { BackLink } from '../../BackLink.tsx';
import { SortBoard } from './SortBoard.tsx';
import { History } from './History.tsx';
import { DeleteSession } from './DeleteSession.tsx';

export const metadata = { title: 'Session · Club Ledger' };

/** The session page shows the latest few; the rest are on /history. */
const SESSION_HISTORY_ROWS = 5;

/** "Dyah Nurcahyani" → "Dyah": the History reads like the notes did. */
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

export default async function SessionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const [{ id }, { edit }] = await Promise.all([params, searchParams]);
  const session = await auth();
  if (!session) redirect('/');
  const { club, s, roster, history, changes } = await timed('Session', async () => {
    const club = await currentClub(session.user.id);
    if (!club) redirect('/setup');
    const [s, roster, history, changes] = await Promise.all([
      prisma.session.findFirst({
        where: { id, clubId: club.id, deletedAt: null },
        include: {
          attendance: { include: { player: { select: { name: true, type: true, priceOverride: true } } } },
          expenses: { orderBy: { id: 'asc' } },
          adjustments: { orderBy: { at: 'asc' }, include: { player: { select: { name: true } }, holder: { select: { name: true } } } },
          club: { select: { holders: { select: { id: true, name: true, kind: true } } } },
        },
      }),
      prisma.player.findMany({
        where: { clubId: club.id },
        select: { id: true, name: true, type: true, priceOverride: true, aliases: { select: { alias: true } } },
        orderBy: { name: 'asc' },
      }),
      prisma.auditLog.findMany({
        where: { sessionId: id, session: { clubId: club.id } },
        orderBy: [{ at: 'desc' }, { id: 'desc' }],
        take: SESSION_HISTORY_ROWS,
        select: { id: true, action: true, before: true, after: true, at: true, actorId: true, actor: { select: { name: true } } },
      }),
      prisma.auditLog.count({ where: { sessionId: id, clubId: club.id } }),
    ]);
    return { club, s, roster, history, changes };
  });
  if (!s) notFound();

  // Organizers' accounts first, Cash last.
  const holders = s.club.holders;
  holders.sort((a, b) => Number(a.kind === 'CASH') - Number(b.kind === 'CASH') || a.name.localeCompare(b.name));
  const day = s.date.toISOString().slice(0, 10);
  const came = s.attendance.filter((a) => !(a.noShow && a.holderId === null && !a.paidByDeposit)).length;
  const editable = s.status === 'OPEN' || edit === '1';
  const prices = { MEMBER: club.memberPrice, RECLUB: club.reclubPrice };

  const holderNames = new Map(holders.map((h) => [h.id, h.name]));
  const entryNames = new Map(s.attendance.map((a) => [a.id, a.player.name]));
  const actorOrder = [...new Set(history.map((h) => h.actorId).reverse())];

  return (
    <main className="screen" style={{ paddingBottom: editable ? 0 : undefined }}>
      <div className="topbar" style={{ justifyContent: 'flex-start' }}>
        <BackLink />
        <div style={{ flexGrow: 1, minWidth: 0 }}>
          <div className="small" style={{ fontWeight: 500 }}>
            {[s.venue, `${came} players`].filter(Boolean).join(' · ')}
          </div>
          <h1 className="display" style={{ fontSize: 22, margin: 0 }}>
            {formatDay(day)}
            {s.time ? ` · ${s.time}` : ''}
          </h1>
        </div>
        <span className="pill" data-status={s.status}>
          {s.status === 'OPEN' ? 'To sort' : 'Closed'}
        </span>
        {s.status === 'CLOSED' &&
          (editable ? (
            <Link href={`/sessions/${s.id}`} className="btn-head" data-primary="true" replace>
              Done
            </Link>
          ) : (
            <Link href={`/sessions/${s.id}?edit=1`} className="btn-head" replace>
              Edit
            </Link>
          ))}
      </div>

      <SortBoard
        sessionId={s.id}
        date={day}
        status={s.status}
        editable={editable}
        holders={holders}
        weeklyCost={{ name: club.fixedCostName, amount: club.fixedCost }}
        newPlayerPrice={club.reclubPrice}
        weeklyTarget={club.weeklyTarget}
        roster={roster.map((p) => ({ id: p.id, name: p.name, type: p.type, price: priceFor(p, prices), aliases: p.aliases.map((a) => a.alias) }))}
        entries={s.attendance.map((a) => ({
          id: a.id,
          playerId: a.playerId,
          name: a.player.name,
          type: a.player.type,
          amount: a.amount,
          holderId: a.holderId,
          paidByDeposit: a.paidByDeposit,
          noShow: a.noShow,
          price: priceFor({ id: a.playerId, ...a.player }, prices),
        }))}
        expenses={s.expenses.map((x) => ({ id: x.id, category: x.category, amount: x.amount }))}
        other={s.adjustments.map((a) => ({
          id: a.id,
          kind: a.kind,
          amount: a.amount,
          note: a.note,
          holderId: a.holderId,
          playerId: a.playerId,
          who: a.kind === 'DEPOSIT' ? (a.player?.name ?? null) : a.kind === 'CHIP_IN' ? a.holder.name.replace(/\s*·\s*transfer$/i, '') : null,
          weeks: a.weeks,
        }))}
      >
        <History
          rows={history.map((h) => ({ ...h, at: h.at.toISOString(), actorName: firstName(h.actor.name) }))}
          ctx={{ holderName: (hid) => holderNames.get(hid), entryName: (eid) => entryNames.get(eid) }}
          actorOrder={actorOrder}
          subtitle="Latest changes"
          more={changes > history.length ? { href: `/history?session=${s.id}`, label: `See all ${changes} changes →` } : undefined}
        />
        <DeleteSession sessionId={s.id} />
      </SortBoard>
    </main>
  );
}
