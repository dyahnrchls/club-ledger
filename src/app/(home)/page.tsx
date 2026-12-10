import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth, signOut } from '../../auth.ts';
import { currentClub } from '../../lib/club.ts';
import { prisma } from '../../lib/db.ts';
import { clubBalanceSql } from '../../lib/ledger.ts';
import { clubPlayerCounts } from '../../lib/players.ts';
import { toMoneySession } from '../../lib/sort.ts';
import { timed } from '../../lib/perf.ts';
import { HISTORY_MONEY_COMPLETE } from '../../lib/features.ts';
import { quietRegulars } from '../../attendance.ts';
import { summarizeSession } from '../../money.ts';
import { formatDay, formatRupiah, todayIn } from '../../lib/format.ts';
import { coveredInMonth } from '../../lib/target.ts';
import { SignIn } from '../SignIn.tsx';
import { InviteOrganizer } from '../InviteOrganizer.tsx';
import { UndoFromLink } from '../UndoFromLink.tsx';
import { RecentlyDeleted } from '../RecentlyDeleted.tsx';
import { recentlyDeleted } from '../../lib/deleted.ts';

async function loadHome(userId: string) {
  const club = await currentClub(userId);
  if (!club) redirect('/setup');

  const month = todayIn().slice(0, 7);
  const monthStart = new Date(`${month}-01T00:00:00Z`);
  const [balance, players, outflows, organizers, sessions, deleted, chipIns] = await Promise.all([
    clubBalanceSql(club.id),
    clubPlayerCounts(club.id),
    prisma.outflow.findMany({ where: { holder: { clubId: club.id } }, orderBy: { at: 'desc' }, take: 5 }),
    prisma.clubOrganizer.findMany({
      where: { clubId: club.id },
      select: { role: true, user: { select: { id: true, name: true, email: true } } },
    }),
    // Only the sessions shown, each with what its net needs, in one query.
    prisma.session.findMany({
      where: { clubId: club.id, deletedAt: null },
      orderBy: { date: 'desc' },
      take: 10,
      select: {
        id: true,
        date: true,
        time: true,
        status: true,
        attendance: { select: { playerId: true, amount: true, holderId: true, paidByDeposit: true, noShow: true } },
        expenses: { select: { category: true, amount: true, holderId: true } },
        adjustments: { select: { amount: true, note: true, holderId: true, kind: true } },
      },
    }),
    recentlyDeleted(prisma, club.id),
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
  return { club, balance, players, outflows, organizers, sessions, deleted, covered };
}

export default async function Home({ searchParams }: { searchParams: Promise<{ undo?: string; msg?: string; t?: string }> }) {
  const session = await auth();
  if (!session) return <SignIn />;
  const { undo, msg, t } = await searchParams;

  const { club, balance, players, outflows, organizers, sessions, deleted, covered } = await timed('Home', () => loadHome(session.user.id));

  // Owner first, then by name.
  organizers.sort((a, b) => Number(a.role !== 'OWNER') - Number(b.role !== 'OWNER') || a.user.name.localeCompare(b.user.name));
  const netBySession = new Map(
    sessions.map((s) => [
      s.id,
      summarizeSession(toMoneySession(s.id, s.date.toISOString().slice(0, 10), s.attendance, s.expenses, null, s.adjustments)).net,
    ]),
  );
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
            ? 'Sorted payments minus expenses'
            : 'Not final: old subsidies, photographer, chip-ins, transfers and Uang Keluar aren’t added yet'}
        </div>
        {covered > 0 && (
          <div style={{ fontSize: 13, color: 'var(--faint-on-dark)' }}>{formatRupiah(covered)} covered by organizers this month</div>
        )}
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
                    <div className="small">{s.attendance.length} players</div>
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

      {outflows.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <h2 className="display h-section">Money out</h2>
            <div className="small">Taken from the kas (uang keluar)</div>
          </div>
          <ul className="list card">
            {outflows.map((o) => (
              <li key={o.id} className="list-row">
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{o.note}</div>
                  <div className="small">{formatDay(o.at.toISOString())}</div>
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--bad)' }}>−{formatRupiah(o.amount)}</div>
              </li>
            ))}
          </ul>
        </section>
      )}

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

      <RecentlyDeleted sessions={deleted} />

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
