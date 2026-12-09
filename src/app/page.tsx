import { redirect } from 'next/navigation';
import { auth, signOut } from '../auth.ts';
import { currentClub } from '../lib/club.ts';
import { formatRupiah } from '../lib/format.ts';
import { SignIn } from './SignIn.tsx';

export default async function Home() {
  const session = await auth();
  if (!session) return <SignIn />;

  const club = await currentClub(session.user.id);
  if (!club) redirect('/setup');

  return (
    <main className="screen">
      <div className="topbar">
        <h1 className="display h-page">{club.name}</h1>
        {/* Import from Reclub is the next screen to build. */}
        <span className="btn btn-primary btn-small" aria-disabled="true" title="Coming next">
          + New session
        </span>
      </div>

      <section className="card-dark" aria-label="Club balance">
        <div className="label">Club balance</div>
        <div className="display amount">{formatRupiah(0)}</div>
        <div style={{ fontSize: 13, color: 'var(--muted-on-dark)' }}>No sessions yet</div>
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 className="display h-section">Recent sessions</h2>
        <div className="card empty">
          <div style={{ fontWeight: 600 }}>No sessions yet</div>
          <div className="small">After your next game, import the player list from Reclub to start.</div>
        </div>
      </section>

      <div className="spacer" />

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
