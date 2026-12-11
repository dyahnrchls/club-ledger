import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth } from '../../auth.ts';
import { currentClub } from '../../lib/club.ts';
import { prisma } from '../../lib/db.ts';
import { timed } from '../../lib/perf.ts';
import { formatDay } from '../../lib/format.ts';
import { entryIdsIn, historyPage } from '../../lib/historyPage.ts';
import { BackLink } from '../BackLink.tsx';
import { History } from '../sessions/[id]/History.tsx';

export const metadata = { title: 'History · Club Ledger' };

/**
 * Every change in the club, newest first, 30 at a time: sessions, money out, players, settings.
 * ?session=<id> shows one session's changes; ?after=<id> is the next page.
 */
export default async function HistoryPage({ searchParams }: { searchParams: Promise<{ session?: string; after?: string }> }) {
  const authSession = await auth();
  if (!authSession) redirect('/');
  const { session: sessionId, after } = await searchParams;

  const { page, holders, names, forSession } = await timed('History', async () => {
    const club = await currentClub(authSession.user.id);
    if (!club) redirect('/setup');
    const [page, holders, forSession] = await Promise.all([
      historyPage(prisma, club.id, { sessionId, after }),
      prisma.holder.findMany({ where: { clubId: club.id }, select: { id: true, name: true } }),
      sessionId ? prisma.session.findFirst({ where: { id: sessionId, clubId: club.id }, select: { id: true, date: true } }) : null,
    ]);
    const ids = entryIdsIn(page.rows);
    const names = ids.length
      ? await prisma.attendance.findMany({ where: { id: { in: ids }, session: { clubId: club.id } }, select: { id: true, player: { select: { name: true } } } })
      : [];
    return { page, holders, names, forSession };
  });

  const holderName = new Map(holders.map((h) => [h.id, h.name]));
  const entryName = new Map(names.map((n) => [n.id, n.player.name]));
  const actorOrder = [...new Set(page.rows.map((r) => r.actorId).reverse())];
  const base = forSession ? `/history?session=${forSession.id}` : '/history';
  const day = forSession ? formatDay(forSession.date.toISOString().slice(0, 10)) : null;

  return (
    <main className="screen">
      <div className="topbar" style={{ justifyContent: 'flex-start' }}>
        <BackLink href={forSession ? `/sessions/${forSession.id}` : '/'} />
        <div>
          <h1 className="display" style={{ fontSize: 22, margin: 0 }}>
            History
          </h1>
          <div className="small">
            {day ? (
              <>
                {day} only · <Link href="/history">Whole club</Link>
              </>
            ) : (
              'Every change in the club: sessions, money out, players, settings'
            )}
          </div>
        </div>
      </div>

      <History
        rows={page.rows.map((r) => ({ ...r, at: r.at.toISOString(), session: forSession ? null : r.session }))}
        ctx={{ holderName: (id) => holderName.get(id), entryName: (id) => entryName.get(id) }}
        actorOrder={actorOrder}
        subtitle={after ? 'Older changes' : 'Newest first'}
        more={page.next ? { href: `${base}${base.includes('?') ? '&' : '?'}after=${page.next}`, label: 'Older changes →' } : undefined}
      />
      {after && (
        <Link href={base} style={{ fontSize: 14, fontWeight: 600, textAlign: 'center' }}>
          Back to the newest
        </Link>
      )}
    </main>
  );
}
