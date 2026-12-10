import { notFound, redirect } from 'next/navigation';
import { auth } from '../../../auth.ts';
import { prisma } from '../../../lib/db.ts';
import { currentClub } from '../../../lib/club.ts';
import { formatDay } from '../../../lib/format.ts';
import { depositBalancesSql } from '../../../lib/ledger.ts';
import { timed } from '../../../lib/perf.ts';
import { BackLink } from '../../BackLink.tsx';
import { SortBoard } from './SortBoard.tsx';

export const metadata = { title: 'Session · Club Ledger' };

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session) redirect('/');
  const { club, s, deposits } = await timed('Session', async () => {
    const club = await currentClub(session.user.id);
    if (!club) redirect('/setup');
    const [s, deposits] = await Promise.all([
      // The session with its attendance, players and the club's holders, in one query.
      prisma.session.findFirst({
        where: { id, clubId: club.id, deletedAt: null },
        include: {
          attendance: { include: { player: { select: { name: true, type: true } } } },
          expenses: { orderBy: { id: 'asc' } },
          topups: { include: { player: { select: { name: true } } }, orderBy: { paidAt: 'asc' } },
          adjustments: { orderBy: { at: 'asc' } },
          club: { select: { holders: { select: { id: true, name: true } } } },
        },
      }),
      depositBalancesSql(club.id),
    ]);
    return { club, s, deposits };
  });
  if (!s) notFound();

  // Organizers' accounts first, Cash last.
  const holders = s.club.holders;
  holders.sort((a, b) => Number(a.name === 'Cash') - Number(b.name === 'Cash') || a.name.localeCompare(b.name));
  const day = s.date.toISOString().slice(0, 10);
  const came = s.attendance.filter((a) => !(a.noShow && a.holderId === null && !a.paidByDeposit)).length;

  return (
    <main className="screen" style={{ paddingBottom: 0 }}>
      <div className="topbar" style={{ justifyContent: 'flex-start' }}>
        <BackLink />
        <div style={{ flexGrow: 1 }}>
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
      </div>

      <SortBoard
        sessionId={s.id}
        date={day}
        status={s.status}
        holders={holders}
        gorCost={club.gorCost}
        entries={s.attendance.map((a) => ({
          id: a.id,
          playerId: a.playerId,
          name: a.player.name,
          type: a.player.type,
          amount: a.amount,
          holderId: a.holderId,
          paidByDeposit: a.paidByDeposit,
          noShow: a.noShow,
        }))}
        expenses={s.expenses.map((x) => ({ id: x.id, category: x.category, amount: x.amount, holderId: x.holderId }))}
        topups={s.topups.map((t) => ({ id: t.id, playerId: t.playerId, name: t.player.name, amount: t.amount, holderId: t.holderId }))}
        deposits={deposits}
        adjustments={s.adjustments.map((a) => ({ id: a.id, amount: a.amount, note: a.note, holderId: a.holderId }))}
      />
    </main>
  );
}
