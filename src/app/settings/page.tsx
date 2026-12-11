import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth } from '../../auth.ts';
import { currentClub } from '../../lib/club.ts';
import { prisma } from '../../lib/db.ts';
import { timed } from '../../lib/perf.ts';
import { BackLink } from '../BackLink.tsx';
import { InviteOrganizer } from '../InviteOrganizer.tsx';
import { SettingsForm } from './SettingsForm.tsx';
import { Accounts } from './Accounts.tsx';

export const metadata = { title: 'Settings · Club Ledger' };

/** This club's own defaults: name, prices, the weekly cost and target, accounts and organizers. */
export default async function SettingsPage() {
  const session = await auth();
  if (!session) redirect('/');
  const { club, holders, organizers } = await timed('Settings', async () => {
    const club = await currentClub(session.user.id);
    if (!club) redirect('/setup');
    const [full, holders, organizers] = await Promise.all([
      prisma.club.findUniqueOrThrow({ where: { id: club.id } }),
      prisma.holder.findMany({ where: { clubId: club.id }, select: { id: true, name: true, kind: true } }),
      prisma.clubOrganizer.findMany({ where: { clubId: club.id }, select: { role: true, user: { select: { id: true, name: true, email: true } } } }),
    ]);
    return { club: full, holders, organizers };
  });
  holders.sort((a, b) => Number(a.kind === 'CASH') - Number(b.kind === 'CASH') || a.name.localeCompare(b.name));
  organizers.sort((a, b) => Number(a.role !== 'OWNER') - Number(b.role !== 'OWNER') || a.user.name.localeCompare(b.user.name));

  return (
    <main className="screen">
      <div className="topbar" style={{ justifyContent: 'flex-start' }}>
        <BackLink />
        <div>
          <h1 className="display" style={{ fontSize: 22, margin: 0 }}>
            Settings
          </h1>
          <div className="small">{club.name}’s own defaults</div>
        </div>
      </div>

      <SettingsForm
        initial={{
          name: club.name,
          memberPrice: String(club.memberPrice),
          reclubPrice: String(club.reclubPrice),
          fixedCostName: club.fixedCostName,
          fixedCost: String(club.fixedCost),
          weeklyTarget: String(club.weeklyTarget),
        }}
      />

      <Accounts accounts={holders} />

      <Link href="/history" className="card list-link month-row" style={{ fontWeight: 600 }}>
        <span style={{ flexGrow: 1 }}>History of every change</span>
        <span aria-hidden="true">→</span>
      </Link>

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
    </main>
  );
}
