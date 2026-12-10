import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { auth } from '../../../auth.ts';
import { prisma } from '../../../lib/db.ts';
import { currentClub } from '../../../lib/club.ts';
import { clubPlayerCounts } from '../../../lib/players.ts';
import { toMoneySession } from '../../../lib/sort.ts';
import { timed } from '../../../lib/perf.ts';
import { formatDay, formatK } from '../../../lib/format.ts';
import { monthlyAttendance, playerStats, usualHolder } from '../../../attendance.ts';
import { DEPOSIT } from '../../../money.ts';
import { BackLink } from '../../BackLink.tsx';
import { PlayerActions } from './PlayerActions.tsx';
import { DepositSection } from './DepositSection.tsx';
import { depositHistory } from '../../../lib/deposit.ts';
import { DEPOSITS_ENABLED } from '../../../lib/features.ts';

export const metadata = { title: 'Player · Club Ledger' };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const longDate = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
};

export default async function PlayerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session) redirect('/');
  const { club, player, rows, players, holders, topups, corrections, imported } = await timed('Player', async () => {
    const club = await currentClub(session.user.id);
    if (!club) redirect('/setup');
    const [player, rows, players, holders, topups, corrections, imported] = await Promise.all([
      prisma.player.findFirst({ where: { id, clubId: club.id }, include: { aliases: { select: { alias: true } } } }),
      // Every session held (for streaks and months), with only this player's entry.
      prisma.session.findMany({
        where: { clubId: club.id, deletedAt: null },
        select: {
          id: true,
          date: true,
          attendance: { where: { playerId: id }, select: { playerId: true, amount: true, holderId: true, paidByDeposit: true, noShow: true } },
        },
      }),
      clubPlayerCounts(club.id),
      prisma.holder.findMany({ where: { clubId: club.id }, select: { id: true, name: true } }),
      DEPOSITS_ENABLED
        ? prisma.depositTopup.findMany({
            where: { playerId: id, player: { clubId: club.id } },
            select: { id: true, amount: true, holderId: true, paidAt: true, sessionId: true, session: { select: { date: true } } },
          })
        : [],
      DEPOSITS_ENABLED
        ? prisma.depositCorrection.findMany({
            where: { playerId: id, player: { clubId: club.id } },
            select: { id: true, amount: true, note: true, at: true, actor: { select: { name: true } } },
          })
        : [],
      // Sessions brought in from the old notes: their deposit lines are marked "imported".
      DEPOSITS_ENABLED
        ? prisma.auditLog.findMany({ where: { action: 'session.import.legacy', session: { clubId: club.id } }, select: { sessionId: true } })
        : [],
    ]);
    return { club, player, rows, players, holders, topups, corrections, imported };
  });
  if (!player) notFound();
  const aliases = player.aliases;
  const sessions = rows.map((r) => toMoneySession(r.id, r.date.toISOString().slice(0, 10), r.attendance, []));

  const holderName = (h: string) => (holders.find((x) => x.id === h)?.name ?? h).replace(/\s*·\s*transfer$/i, '');
  const s = playerStats(id, sessions);
  const usual = usualHolder(id, sessions);
  const price = player.priceOverride ?? (player.type === 'MEMBER' ? club.memberPrice : club.reclubPrice);
  const months = monthlyAttendance(id, sessions).filter((m) => !s.firstSeen || m.month >= s.firstSeen.slice(0, 7));
  const maxHeld = Math.max(1, ...months.map((m) => m.held));
  const heldSince = sessions.filter((x) => !x.deletedAt && s.firstSeen && x.date >= s.firstSeen).length;
  const streakStart = s.streak > 0 ? sessions.filter((x) => !x.deletedAt).sort((a, b) => b.date.localeCompare(a.date))[s.streak - 1]?.date : null;

  const importedIds = new Set(imported.map((a) => a.sessionId));
  const deposit = depositHistory({
    topups: topups.map((t) => ({
      id: t.id,
      // A top-up taken at a session is dated by that session, not by when it was typed in.
      date: (t.session?.date ?? t.paidAt).toISOString(),
      amount: t.amount,
      holderId: t.holderId,
      imported: t.sessionId !== null && importedIds.has(t.sessionId),
    })),
    uses: rows.flatMap((r) =>
      r.attendance
        .filter((a) => a.paidByDeposit)
        .map((a) => ({ sessionId: r.id, date: r.date.toISOString(), amount: a.amount, noShow: a.noShow, imported: importedIds.has(r.id) })),
    ),
    corrections: corrections.map((c) => ({ id: c.id, date: c.at.toISOString(), amount: c.amount, note: c.note, by: c.actor.name })),
  });
  // Organizers' accounts first, Cash last, as on the Sort screen.
  const holderChoices = [...holders].sort((a, b) => Number(a.name === 'Cash') - Number(b.name === 'Cash') || a.name.localeCompare(b.name));

  const recent = sessions
    .filter((x) => !x.deletedAt && x.entries.some((e) => e.playerId === id))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8)
    .map((x) => {
      const e = x.entries.find((en) => en.playerId === id)!;
      const paid =
        e.paidTo === null
          ? e.noShow
            ? 'Didn’t come'
            : 'Unpaid'
          : e.paidTo === DEPOSIT
            ? 'From deposit'
            : `Paid to ${holderName(e.paidTo)}`;
      return { id: x.id, date: x.date, paid: e.noShow && e.paidTo ? `${paid} · no-show` : paid, unpaid: e.paidTo === null && !e.noShow };
    });

  return (
    <main className="screen">
      <div className="topbar" style={{ justifyContent: 'flex-start', alignItems: 'flex-start' }}>
        <BackLink href="/players" />
        <div style={{ flexGrow: 1 }}>
          <h1 className="display" style={{ fontSize: 24, margin: 0 }}>
            {player.name}
          </h1>
          <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
            <span className={player.type === 'MEMBER' ? 'tag tag-member' : 'tag'}>
              {player.type === 'MEMBER' ? 'Member' : 'Reclub'} · {formatK(price)}
              {player.priceOverride !== null ? ' (fixed)' : ''}
            </span>
            {usual && <span className="tag tag-outline">Usually pays {holderName(usual)}</span>}
          </div>
          {aliases.length > 0 && <div className="small" style={{ marginTop: 6 }}>Also written as: {aliases.map((a) => a.alias).join(', ')}</div>}
        </div>
      </div>

      <div className="grid-2">
        <div className="card-dark" style={{ borderRadius: 14, padding: 14, gap: 2 }}>
          <div className="label" style={{ fontSize: 12 }}>
            Sessions
          </div>
          <div className="display" style={{ fontSize: 26 }}>
            {s.sessions} <span style={{ fontSize: 14, color: 'var(--muted-on-dark)', fontWeight: 500 }}>of {heldSince}</span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--good-on-dark)' }}>
            {heldSince ? `Came to ${Math.round((s.sessions / heldSince) * 100)}% since first time` : 'No sessions yet'}
          </div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="small">Current streak</div>
          <div className="display" style={{ fontSize: 26 }}>
            {s.streak} <span style={{ fontSize: 14, color: 'var(--muted)', fontWeight: 500 }}>week{s.streak === 1 ? '' : 's'}</span>
          </div>
          <div className="small">{streakStart ? `Since ${formatDay(streakStart).split(', ')[1]}` : 'Missed the last session'}</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="small">First session</div>
          <div style={{ fontSize: 16, fontWeight: 700, marginTop: 4 }}>{s.firstSeen ? longDate(s.firstSeen) : '–'}</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="small">Last session</div>
          <div style={{ fontSize: 16, fontWeight: 700, marginTop: 4 }}>{s.lastSeen ? longDate(s.lastSeen) : '–'}</div>
        </div>
      </div>

      {months.length > 0 && (
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }} aria-label="Sessions each month">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
            <h2 className="display" style={{ fontSize: 16, margin: 0 }}>
              Each month
            </h2>
            <div className="small" style={{ display: 'flex', gap: 10 }}>
              <span className="legend">
                <span className="swatch" style={{ background: 'var(--accent)' }} />
                Came
              </span>
              <span className="legend">
                <span className="swatch" style={{ background: '#e3e0d8' }} />
                Sessions held
              </span>
            </div>
          </div>
          <div className="bars">
            {months.map((m) => (
              <div key={m.month} className="bar-col">
                <div style={{ fontSize: 11, fontWeight: 600 }}>{m.came}</div>
                <div
                  className="bar-held"
                  style={{ height: `calc((100% - 36px) * ${m.held / maxHeld})` }}
                  role="img"
                  aria-label={`${MONTHS[Number(m.month.slice(5)) - 1]}: came ${m.came} of ${m.held}`}
                >
                  <div className="bar-came" style={{ height: `${(m.came / m.held) * 100}%` }} />
                </div>
                <div className="small" style={{ fontSize: 11 }}>
                  {MONTHS[Number(m.month.slice(5)) - 1]}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {DEPOSITS_ENABLED && (
        <DepositSection
          playerId={player.id}
          name={player.name}
          price={price}
          balance={deposit.balance}
          lines={deposit.lines}
          holders={holderChoices}
          usualHolderId={usual}
        />
      )}

      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 className="display h-section">Recent sessions</h2>
        <ul className="list card">
          {recent.map((r) => (
            <li key={r.id}>
              <Link href={`/sessions/${r.id}`} className="list-row list-link">
                <span style={{ fontSize: 14 }}>{formatDay(r.date)}</span>
                <span className="small" style={{ fontSize: 13, color: r.unpaid ? 'var(--bad)' : undefined }}>
                  {r.paid}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <PlayerActions
        player={{ id: player.id, name: player.name, type: player.type, priceOverride: player.priceOverride }}
        others={players.filter((p) => p.id !== id).map((p) => ({ id: p.id, name: p.name, sessions: p.sessions }))}
      />
    </main>
  );
}
