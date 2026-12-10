import { redirect } from 'next/navigation';
import { auth } from '../../../auth.ts';
import { currentClub } from '../../../lib/club.ts';
import { prisma } from '../../../lib/db.ts';
import { clubBalanceSql } from '../../../lib/ledger.ts';
import { moneyOutSuggestions } from '../../../lib/moneyOut.ts';
import { todayIn } from '../../../lib/format.ts';
import { BackLink } from '../../BackLink.tsx';
import { MoneyOutForm } from '../MoneyOutForm.tsx';

export const metadata = { title: 'Add money out · Club Ledger' };

export default async function NewMoneyOut() {
  const session = await auth();
  if (!session) redirect('/');
  const club = await currentClub(session.user.id);
  if (!club) redirect('/setup');
  const [balance, suggestions] = await Promise.all([clubBalanceSql(club.id), moneyOutSuggestions(prisma, club.id)]);
  return (
    <main className="screen">
      <div className="topbar" style={{ justifyContent: 'flex-start' }}>
        <BackLink href="/money-out" />
        <div>
          <h1 className="display" style={{ fontSize: 22, margin: 0 }}>
            Money out
          </h1>
          <div className="small">Taken from the club balance, so it goes down.</div>
        </div>
      </div>
      <MoneyOutForm editing={null} balance={balance.total} suggestions={suggestions} today={todayIn()} />
    </main>
  );
}
