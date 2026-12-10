import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth, signOut } from '../../auth.ts';
import { currentClub } from '../../lib/club.ts';
import { prisma } from '../../lib/db.ts';
import { clubBalanceSql, depositBalancesSql } from '../../lib/ledger.ts';
import { clubPlayerCounts } from '../../lib/players.ts';
import { toMoneySession } from '../../lib/sort.ts';
import { timed } from '../../lib/perf.ts';
import { DEPOSITS_ENABLED, HISTORY_MONEY_COMPLETE } from '../../lib/features.ts';
import { quietRegulars } from '../../attendance.ts';
import { summarizeSession } from '../../money.ts';
import { formatDay, formatRupiah } from '../../lib/format.ts';
import { SignIn } from '../SignIn.tsx';
import { InviteOrganizer } from '../InviteOrganizer.tsx';
import { UndoFromLink } from '../UndoFromLink.tsx';
import { RecentlyDeleted } from '../RecentlyDeleted.tsx';
import { recentlyDeleted } from '../../lib/deleted.ts';

async function loadHome(userId: string) {
  const club = await currentClub(userId);
  if (!club) redirect('/setup');

  const [balance, deposits, players, outflows, organizers, sessions, deleted] = await Promise.all([
    clubBalanceSql(club.id),
    DEPOSITS_ENABLED ? depositBalancesSql(club.id) : ({} as Record<string, number>),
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
        adjustments: { select: { amount: true, note: true, holderId: true } },
      },
    }),
    recentlyDeleted(prisma, club.id),
  ]);
  return { club, balance, deposits, players, outflows, organizers, sessions, deleted };
}

export default async function Home({ searchParams }: { searchParams: Promise<{ undo?: string; msg?: string; t?: string }> }) {
  const session = await auth();
  if (!session) return <SignIn />;
  const { undo, msg, t } = await searchParams;

  const { club, balance, deposits, players, outflows, organizers, sessions, deleted } = await timed('Home', () => loadHome(session.user.id));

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
  const depositPlayers = Object.keys(deposits)
    .filter((id) => deposits[id] !== 0 && byId.has(id))
    .map((id) => byId.get(id)!)
    .sort((a, b) => (deposits[b.id] ?? 0) - (deposits[a.id] ?? 0));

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

      {depositPlayers.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <h2 className="display h-section">Deposits</h2>
            <div className="small">Paid in advance, used one session at a time</div>
          </div>
          <ul className="list card">
            {depositPlayers.map((p) => (
              <li key={p.id} className="list-row">
                <div style={{ fontSize: 14, fontWeight: 600 }}>{p.name}</div>
                <div style={{ fontSize: 14, fontWeight: 700, color: (deposits[p.id] ?? 0) < 0 ? 'var(--bad)' : 'var(--ink)' }}>
                  {formatRupiah(deposits[p.id] ?? 0)}
                  {(deposits[p.id] ?? 0) < 0 && <span className="small" style={{ color: 'var(--bad)' }}> owes</span>}
                </div>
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
