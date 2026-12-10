import { redirect } from 'next/navigation';
import { auth } from '../../auth.ts';
import { currentClub } from '../../lib/club.ts';
import { clubPlayerCounts, organizerNames } from '../../lib/players.ts';
import { timed } from '../../lib/perf.ts';
import { BackLink } from '../BackLink.tsx';
import { PlayerList } from './PlayerList.tsx';

export const metadata = { title: 'Players · Club Ledger' };

export default async function PlayersPage() {
  const session = await auth();
  if (!session) redirect('/');
  const { all, organizers } = await timed('Players', async () => {
    const club = await currentClub(session.user.id);
    if (!club) redirect('/setup');
    const [all, organizers] = await Promise.all([clubPlayerCounts(club.id), organizerNames(club.id)]);
    return { all, organizers };
  });
  // Organizers play too, but they run the club: keep their records, just leave them off this list.
  const players = all.filter((p) => !organizers.has(p.name.trim().toLowerCase()));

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
          sessions: p.sessions,
          lastSeen: p.lastSeen,
        }))}
      />
    </main>
  );
}
