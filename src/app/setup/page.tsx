import { redirect } from 'next/navigation';
import { auth } from '../../auth.ts';
import { currentClub } from '../../lib/club.ts';
import { CLUB_DEFAULTS } from '../../lib/clubForm.ts';
import { SetupForm } from './SetupForm.tsx';

export const metadata = { title: 'Create your club · Club Ledger' };

const thousands = (n: number) => n.toLocaleString('id-ID');

export default async function SetupPage() {
  const session = await auth();
  if (!session) redirect('/');
  if (await currentClub(session.user.id)) redirect('/');

  const firstName = session.user.name?.split(' ')[0] ?? '';

  return (
    <main className="screen">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 12 }}>
        <h1 className="display h-page">Create your club</h1>
        <p className="lede">Set this up once. You can invite co-organizers from the home screen.</p>
        <p className="small">Joining a club someone else runs? Open the invite link they sent you instead.</p>
      </div>
      <SetupForm
        defaults={{
          name: '',
          holderName: firstName,
          memberPrice: thousands(CLUB_DEFAULTS.memberPrice),
          reclubPrice: thousands(CLUB_DEFAULTS.reclubPrice),
          fixedCost: thousands(CLUB_DEFAULTS.fixedCost),
        }}
      />
    </main>
  );
}
