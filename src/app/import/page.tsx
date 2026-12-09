import { redirect } from 'next/navigation';
import { auth } from '../../auth.ts';
import { currentClub } from '../../lib/club.ts';
import { clubPlayers } from '../../lib/clubPlayers.ts';
import { ImportForm } from './ImportForm.tsx';

export const metadata = { title: 'Import from Reclub · Club Ledger' };

export default async function ImportPage() {
  const session = await auth();
  if (!session) redirect('/');
  const club = await currentClub(session.user.id);
  if (!club) redirect('/setup');

  return (
    <ImportForm
      players={await clubPlayers(club.id)}
      prices={{ MEMBER: club.memberPrice, RECLUB: club.reclubPrice }}
    />
  );
}
