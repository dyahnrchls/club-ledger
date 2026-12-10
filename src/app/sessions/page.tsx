import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth } from '../../auth.ts';
import { currentClub } from '../../lib/club.ts';
import { prisma } from '../../lib/db.ts';
import { timed } from '../../lib/perf.ts';
import { formatMonth, todayIn } from '../../lib/format.ts';
import { parseMonth, sessionMonths, sessionRows } from '../../lib/sessionMonths.ts';
import { recentlyDeleted } from '../../lib/deleted.ts';
import { BackLink } from '../BackLink.tsx';
import { RecentlyDeleted } from '../RecentlyDeleted.tsx';
import { SessionRows, signedRupiah } from '../SessionRows.tsx';

export const metadata = { title: 'All sessions · Club Ledger' };

/**
 * All sessions by month: each month with its count and net. Tapping a month opens it (?open=2026-11)
 * and only then are its sessions loaded. The latest month starts open.
 */
export default async function SessionsPage({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const session = await auth();
  if (!session) redirect('/');
  const { open: openParam } = await searchParams;

  const { months, rows, open, deleted } = await timed('Sessions', async () => {
    const club = await currentClub(session.user.id);
    if (!club) redirect('/setup');
    const [months, deleted] = await Promise.all([sessionMonths(prisma, club.id), recentlyDeleted(prisma, club.id)]);
    const open = openParam === 'none' ? null : (parseMonth(openParam) ?? months[0]?.month ?? null);
    const rows = open ? await sessionRows(prisma, club.id, { month: open }) : [];
    return { months, rows, open, deleted };
  });
  const total = months.reduce((a, m) => a + m.count, 0);
  const thisMonth = todayIn().slice(0, 7);

  return (
    <main className="screen">
      <div className="topbar" style={{ justifyContent: 'flex-start' }}>
        <BackLink />
        <div>
          <h1 className="display" style={{ fontSize: 22, margin: 0 }}>
            Sessions
          </h1>
          <div className="small">
            {total === 0 ? 'No sessions yet' : `${total} session${total === 1 ? '' : 's'} since ${formatMonth(months.at(-1)!.month).split(' ')[0]} · tap a month`}
          </div>
        </div>
      </div>

      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {months.map((m) => {
          const isOpen = m.month === open;
          return (
            <li key={m.month} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Link
                href={`/sessions?open=${isOpen ? 'none' : m.month}`}
                scroll={false}
                replace
                className="card list-link month-row"
                aria-expanded={isOpen}
              >
                <div style={{ flexGrow: 1 }}>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>{formatMonth(m.month)}</div>
                  <div className="small">
                    {m.count} session{m.count === 1 ? '' : 's'}
                    {m.month === thisMonth ? ' so far' : ''}
                  </div>
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, color: m.net >= 0 ? 'var(--good)' : 'var(--bad)' }}>{signedRupiah(m.net)}</div>
                <span aria-hidden="true" style={{ color: 'var(--muted)', width: 14, textAlign: 'center' }}>
                  {isOpen ? '▾' : '▸'}
                </span>
              </Link>
              {isOpen && <SessionRows rows={rows} />}
            </li>
          );
        })}
      </ul>

      <RecentlyDeleted sessions={deleted} />
    </main>
  );
}
