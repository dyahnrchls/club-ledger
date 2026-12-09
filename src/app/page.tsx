import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth, signOut } from '../auth.ts';
import { currentClub } from '../lib/club.ts';
import { prisma } from '../lib/db.ts';
import { clubSummary } from '../lib/ledger.ts';
import { formatDay, formatRupiah } from '../lib/format.ts';
import { SignIn } from './SignIn.tsx';

export default async function Home() {
  const session = await auth();
  if (!session) return <SignIn />;

  const club = await currentClub(session.user.id);
  if (!club) redirect('/setup');

  const { balance, netBySession } = await clubSummary(club.id);
  const sessions = await prisma.session.findMany({
    where: { clubId: club.id, deletedAt: null },
    orderBy: { date: 'desc' },
    take: 10,
    select: { id: true, date: true, time: true, status: true, _count: { select: { attendance: true } } },
  });

  return (
    <main className="screen">
      <div className="topbar">
        <h1 className="display h-page">{club.name}</h1>
        <Link href="/import" className="btn btn-primary btn-small">
          + New session
        </Link>
      </div>

      <section className="card-dark" aria-label="Club balance">
        <div className="label">Club balance</div>
        <div className="display amount">{formatRupiah(balance.total)}</div>
        <div style={{ fontSize: 13, color: 'var(--muted-on-dark)' }}>Sorted payments minus expenses</div>
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 className="display h-section">Recent sessions</h2>
        {sessions.length === 0 ? (
          <div className="card empty">
            <div style={{ fontWeight: 600 }}>No sessions yet</div>
            <div className="small">After your next game, import the player list from Reclub to start.</div>
          </div>
        ) : (
          <ul className="list card">
            {sessions.map((s) => (
              <li key={s.id}>
                <Link href={`/sessions/${s.id}`} className="list-row list-link">
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{formatDay(s.date.toISOString())}</div>
                    <div className="small">{s._count.attendance} players</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: (netBySession.get(s.id) ?? 0) >= 0 ? 'var(--good)' : 'var(--bad)' }}>
                      {(netBySession.get(s.id) ?? 0) >= 0 ? '+' : ''}
                      {formatRupiah(netBySession.get(s.id) ?? 0)}
                    </div>
                    <div className="small" style={{ fontWeight: 600, color: s.status === 'OPEN' ? 'var(--accent-hover)' : 'var(--good)' }}>
                      {s.status === 'OPEN' ? 'To sort' : 'Closed'}
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="spacer" />

      <form
        action={async () => {
          'use server';
          await signOut({ redirectTo: '/' });
        }}
        style={{ display: 'flex', justifyContent: 'center' }}
      >
        <button type="submit" className="btn btn-ghost">
          Sign out ({session.user.email})
        </button>
      </form>
    </main>
  );
}
