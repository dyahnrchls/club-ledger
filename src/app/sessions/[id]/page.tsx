import { notFound, redirect } from 'next/navigation';
import { auth } from '../../../auth.ts';
import { prisma } from '../../../lib/db.ts';
import { currentClub } from '../../../lib/club.ts';
import { formatDay, formatRupiah } from '../../../lib/format.ts';
import { BackLink } from '../../BackLink.tsx';

export const metadata = { title: 'Session · Club Ledger' };

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session) redirect('/');
  const club = await currentClub(session.user.id);
  if (!club) redirect('/setup');

  const s = await prisma.session.findFirst({
    where: { id, clubId: club.id, deletedAt: null },
    include: {
      attendance: {
        include: { player: true },
        orderBy: { player: { name: 'asc' } },
      },
    },
  });
  if (!s) notFound();

  const day = s.date.toISOString().slice(0, 10);
  const expected = s.attendance.reduce((sum, a) => sum + a.amount, 0);

  return (
    <main className="screen">
      <div className="topbar" style={{ justifyContent: 'flex-start' }}>
        <BackLink />
        <div>
          <h1 className="display" style={{ fontSize: 22, margin: 0 }}>
            {formatDay(day)}
            {s.time ? ` · ${s.time}` : ''}
          </h1>
          <div className="small">{[s.venue, `${s.attendance.length} players`].filter(Boolean).join(' · ')}</div>
        </div>
      </div>

      <section className="card-dark" aria-label="Expected income">
        <div className="label">Expected from players</div>
        <div className="display amount">{formatRupiah(expected)}</div>
        <div style={{ fontSize: 13, color: 'var(--muted-on-dark)' }}>Nobody is sorted yet. Sorting who paid comes next.</div>
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 className="display h-section">Players</h2>
        <ul className="list card">
          {s.attendance.map((a) => (
            <li key={a.id} className="list-row">
              <div>
                <div style={{ fontSize: 14, fontWeight: 600 }}>{a.player.name}</div>
                <div className="small">{a.player.type === 'MEMBER' ? 'Member' : 'Reclub'}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 14, fontWeight: 700 }}>{formatRupiah(a.amount)}</div>
                <div className="small" style={{ color: 'var(--accent-hover)' }}>
                  Unpaid
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
