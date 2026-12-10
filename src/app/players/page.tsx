import { redirect } from 'next/navigation';
import { auth } from '../../auth.ts';
import { currentClub } from '../../lib/club.ts';
import { clubPlayerSummaries } from '../../lib/players.ts';
import { BackLink } from '../BackLink.tsx';
import { PlayerList } from './PlayerList.tsx';

export const metadata = { title: 'Players · Club Ledger' };

export default async function PlayersPage() {
  const session = await auth();
  if (!session) redirect('/');
  const club = await currentClub(session.user.id);
  if (!club) redirect('/setup');
  const { players } = await clubPlayerSummaries(club.id);

  return (
    <main className="screen">
      <div className="topbar" style={{ justifyContent: 'flex-start' }}>
        <BackLink />
        <div>
          <h1 className="display" style={{ fontSize: 22, margin: 0 }}>
            Players
          </h1>
          <div className="small">{players.length} people have played</div>
        </div>
      </div>
      <PlayerList
        players={players.map((p) => ({
          id: p.id,
          name: p.name,
          type: p.type,
          sessions: p.stats.sessions,
          lastSeen: p.stats.lastSeen,
        }))}
      />
    </main>
  );
}
