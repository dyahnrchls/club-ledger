import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth, signOut } from '../../auth.ts';
import { currentClub } from '../../lib/club.ts';
import { prisma } from '../../lib/db.ts';
import { clubBalanceSql } from '../../lib/ledger.ts';
import { clubPlayerCounts } from '../../lib/players.ts';
import { timed } from '../../lib/perf.ts';
import { HISTORY_MONEY_COMPLETE } from '../../lib/features.ts';
import { sessionRows } from '../../lib/sessionMonths.ts';
import { quietRegulars } from '../../attendance.ts';
import { formatDay, formatRupiah, todayIn } from '../../lib/format.ts';
import { coveredInMonth } from '../../lib/target.ts';
import { SignIn } from '../SignIn.tsx';
import { InviteOrganizer } from '../InviteOrganizer.tsx';
import { UndoFromLink } from '../UndoFromLink.tsx';
import { SessionRows } from '../SessionRows.tsx';

async function loadHome(userId: string) {
  const club = await currentClub(userId);
  if (!club) redirect('/setup');

  const month = todayIn().slice(0, 7);
  const monthStart = new Date(`${month}-01T00:00:00Z`);
  const [balance, players, outflows, organizers, sessions, chipIns] = await Promise.all([
    clubBalanceSql(club.id),
    clubPlayerCounts(club.id),
    prisma.outflow.findMany({ where: { clubId: club.id }, orderBy: [{ at: 'desc' }, { id: 'desc' }], take: 3 }),
    prisma.clubOrganizer.findMany({
      where: { clubId: club.id },
      select: { role: true, user: { select: { id: true, name: true, email: true } } },
    }),
    // Only the latest few, each with its net added up by the database.
    sessionRows(prisma, club.id, { take: 5 }),
    // Chip-ins of this month's sessions: "covered by organizers this month".
    prisma.adjustment.findMany({
      where: { kind: 'CHIP_IN', session: { clubId: club.id, deletedAt: null, date: { gte: monthStart } } },
      select: { amount: true, kind: true, session: { select: { date: true } } },
    }),
  ]);
  const covered = coveredInMonth(
    chipIns.map((c) => ({ amount: c.amount, kind: c.kind, date: c.session!.date.toISOString().slice(0, 10) })),
    month,
  );
  return { club, balance, players, outflows, organizers, sessions, covered };
}

export default async function Home({ searchParams }: { searchParams: Promise<{ undo?: string; msg?: string; t?: string }> }) {
  const session = await auth();
  if (!session) return <SignIn />;
  const { undo, msg, t } = await searchParams;

  const { club, balance, players, outflows, organizers, sessions, covered } = await timed('Home', () => loadHome(session.user.id));

  // Owner first, then by name.
  organizers.sort((a, b) => Number(a.role !== 'OWNER') - Number(b.role !== 'OWNER') || a.user.name.localeCompare(b.user.name));
  const byId = new Map(players.map((p) => [p.id, p]));
  const top = players.slice(0, 6); // already most sessions first
  const today = new Date().toISOString().slice(0, 10);
  const quiet = quietRegulars(players, today).slice(0, 5);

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
        <div style={{ fontSize: 13, color: 'var(--muted-on-dark)' }}>
          {HISTORY_MONEY_COMPLETE
            ? 'After expenses and money out'
            : 'Not final: old subsidies, photographer, chip-ins, transfers and Uang Keluar aren’t added yet'}
        </div>
        {covered > 0 && (
          <div style={{ fontSize: 13, color: 'var(--faint-on-dark)' }}>{formatRupiah(covered)} covered by organizers this month</div>
        )}
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h2 className="display h-section">Latest sessions</h2>
          {sessions.length > 0 && (
            <Link href="/sessions" style={{ fontSize: 14, fontWeight: 600 }}>
              All sessions by month →
            </Link>
          )}
        </div>
        {sessions.length === 0 ? (
          <div className="card empty">
            <div style={{ fontWeight: 600 }}>No sessions yet</div>
            <div className="small">After your next game, import the player list from Reclub to start.</div>
          </div>
        ) : (
          <SessionRows rows={sessions} />
        )}
      </section>

      {quiet.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <h2 className="display h-section">Regulars gone quiet</h2>
            <div className="small">5+ sessions, not seen in 60+ days</div>
          </div>
          <ul className="list card">
            {quiet.map((id) => (
              <li key={id}>
                <Link href={`/players/${id}`} className="list-row list-link">
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{byId.get(id)?.name}</div>
                    <div className="small">{byId.get(id)?.sessions} sessions</div>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent-hover)' }}>
                    Last: {formatDay(byId.get(id)?.lastSeen ?? today).split(', ')[1]}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {top.length > 0 && top[0]!.sessions > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <h2 className="display h-section">Most sessions</h2>
            <Link href="/players" style={{ fontSize: 14, fontWeight: 600 }}>
              All {players.length} players
            </Link>
          </div>
          <div className="stats-3">
            {top.map((p) => (
              <Link key={p.id} href={`/players/${p.id}`} className="stat list-link">
                <div className="display" style={{ fontSize: 20 }}>
                  {p.sessions}
                </div>
                <div className="small">{p.name}</div>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <div>
            <h2 className="display h-section">Money out</h2>
            <div className="small">Taken from the club balance</div>
          </div>
          <Link href={outflows.length > 0 ? '/money-out' : '/money-out/new'} style={{ fontSize: 14, fontWeight: 600 }}>
            {outflows.length > 0 ? 'See all →' : '+ Add'}
          </Link>
        </div>
        {outflows.length > 0 && (
          <ul className="list card">
            {outflows.map((o) => (
              <li key={o.id}>
                <Link href={`/money-out/${o.id}`} className="list-row list-link">
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{o.note}</div>
                    <div className="small">{formatDay(o.at.toISOString())}</div>
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--bad)' }}>−{formatRupiah(o.amount)}</div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div>
          <h2 className="display h-section">Organizers</h2>
          <div className="small">Everyone here can import and sort sessions</div>
        </div>
        <ul className="list card">
          {organizers.map((o) => (
            <li key={o.user.id} className="list-row">
              <div>
                <div style={{ fontSize: 14, fontWeight: 600 }}>
                  {o.user.name}
                  {o.user.id === session.user.id && <span className="small"> (you)</span>}
                </div>
                <div className="small">{o.user.email}</div>
              </div>
              <span className={o.role === 'OWNER' ? 'tag tag-member' : 'tag'}>{o.role === 'OWNER' ? 'Owner' : 'Organizer'}</span>
            </li>
          ))}
        </ul>
        <InviteOrganizer clubName={club.name} />
      </section>

      <div className="spacer" />

      {undo && msg && <UndoFromLink auditId={undo} summary={msg} at={Number(t) || 0} />}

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
