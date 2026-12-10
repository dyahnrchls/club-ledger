import { notFound, redirect } from 'next/navigation';
import { auth } from '../../../auth.ts';
import { currentClub } from '../../../lib/club.ts';
import { prisma } from '../../../lib/db.ts';
import { clubBalanceSql } from '../../../lib/ledger.ts';
import { moneyOutSuggestions } from '../../../lib/moneyOut.ts';
import { todayIn } from '../../../lib/format.ts';
import { BackLink } from '../../BackLink.tsx';
import { MoneyOutForm } from '../MoneyOutForm.tsx';

export const metadata = { title: 'Change money out · Club Ledger' };

export default async function EditMoneyOut({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session) redirect('/');
  const { id } = await params;
  const club = await currentClub(session.user.id);
  if (!club) redirect('/setup');
  const [row, balance, suggestions] = await Promise.all([
    prisma.outflow.findFirst({ where: { id, clubId: club.id } }),
    clubBalanceSql(club.id),
    moneyOutSuggestions(prisma, club.id),
  ]);
  if (!row) notFound();
  const date = row.at.toISOString().slice(0, 10);
  const today = todayIn();
  return (
    <main className="screen">
      <div className="topbar" style={{ justifyContent: 'flex-start' }}>
        <BackLink href="/money-out" />
        <div>
          <h1 className="display" style={{ fontSize: 22, margin: 0 }}>
            Change money out
          </h1>
          <div className="small">Saving or deleting can be undone for a few minutes.</div>
        </div>
      </div>
      <MoneyOutForm
        editing={{ id: row.id, amount: row.amount, note: row.note, date }}
        balance={balance.total}
        suggestions={suggestions}
        today={date > today ? date : today}
      />
    </main>
  );
}
