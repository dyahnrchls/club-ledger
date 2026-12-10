import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth } from '../../auth.ts';
import { currentClub } from '../../lib/club.ts';
import { prisma } from '../../lib/db.ts';
import { timed } from '../../lib/perf.ts';
import { formatDay, formatMonth, formatRupiah } from '../../lib/format.ts';
import { moneyOutByMonth } from '../../lib/moneyOut.ts';
import { BackLink } from '../BackLink.tsx';
import { UndoFromLink } from '../UndoFromLink.tsx';

export const metadata = { title: 'Money out · Club Ledger' };

/** All money out, by month, with the total spent. Tap an entry to change or delete it. */
export default async function MoneyOutPage({ searchParams }: { searchParams: Promise<{ undo?: string; msg?: string; t?: string }> }) {
  const session = await auth();
  if (!session) redirect('/');
  const { undo, msg, t } = await searchParams;
  const list = await timed('Money out', async () => {
    const club = await currentClub(session.user.id);
    if (!club) redirect('/setup');
    return moneyOutByMonth(prisma, club.id);
  });
  const since = list.since ? formatMonth(list.since).split(' ')[0] : null;

  return (
    <main className="screen">
      <div className="topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <BackLink />
          <div>
            <h1 className="display" style={{ fontSize: 22, margin: 0 }}>
              Money out
            </h1>
            <div className="small">{list.count === 0 ? 'Nothing yet' : `${list.count} entr${list.count === 1 ? 'y' : 'ies'} since ${since}`}</div>
          </div>
        </div>
        <Link href="/money-out/new" className="btn btn-primary btn-small">
          + Add
        </Link>
      </div>

      {list.count === 0 ? (
        <div className="card empty">
          <div style={{ fontWeight: 600 }}>No money out yet</div>
          <div className="small">Spending from the club balance, like paying off the house or a fridge, goes here.</div>
        </div>
      ) : (
        <>
          <section className="card-dark" aria-label="Total spent">
            <div className="label">Spent since {since}</div>
            <div className="display amount">{formatRupiah(list.total)}</div>
          </section>
          {list.months.map((m) => (
            <section key={m.month} style={{ display: 'flex', flexDirection: 'column', gap: 8 }} aria-label={formatMonth(m.month)}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <h2 className="display h-section">{formatMonth(m.month)}</h2>
                <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--bad)' }}>−{formatRupiah(m.total)}</span>
              </div>
              <ul className="list card">
                {m.items.map((o) => (
                  <li key={o.id}>
                    <Link href={`/money-out/${o.id}`} className="list-row list-link">
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 600 }}>{o.note}</div>
                        <div className="small">{formatDay(o.date)}</div>
                      </div>
                      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--bad)' }}>−{formatRupiah(o.amount)}</div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}

      {undo && msg && <UndoFromLink auditId={undo} summary={msg} at={Number(t) || 0} path="/money-out" />}
    </main>
  );
}
