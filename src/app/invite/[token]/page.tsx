import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth, signIn, signOut } from '../../../auth.ts';
import { prisma } from '../../../lib/db.ts';
import { currentClub } from '../../../lib/club.ts';
import { inviteStatus } from '../../../lib/invites.ts';
import { JoinForm } from './JoinForm.tsx';

export const metadata = { title: 'Join a club · Club Ledger' };

function Dead({ title, body }: { title: string; body: string }) {
  return (
    <main className="screen">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 12 }}>
        <h1 className="display h-page">{title}</h1>
        <p className="lede">{body}</p>
      </div>
      <Link href="/" className="btn btn-outline">
        Go to Club Ledger
      </Link>
    </main>
  );
}

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await prisma.invite.findUnique({
    where: { token },
    include: { club: { select: { id: true, name: true } } },
  });
  if (!invite) {
    return <Dead title="This link doesn’t work" body="Check you copied the whole link, or ask the organizer for a new one." />;
  }

  const session = await auth();
  const status = inviteStatus(invite, new Date());

  if (session) {
    const mine = await prisma.clubOrganizer.findUnique({
      where: { clubId_userId: { clubId: invite.clubId, userId: session.user.id } },
    });
    if (mine) redirect('/');
  }

  if (status === 'used') {
    return <Dead title="This link was already used" body="Each invite link adds one organizer. Ask for a new one." />;
  }
  if (status === 'expired') {
    return <Dead title="This link has expired" body="Invite links work for 7 days. Ask for a new one." />;
  }

  const clubName = invite.club.name;

  if (!session) {
    return (
      <main className="screen dark">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--muted-on-dark)' }}>
            You’re invited to organize
          </div>
          <h1 className="display h-hero">{clubName}</h1>
          <p className="lede">Sort who paid, track the kas, and see the same sessions as the other organizers.</p>
        </div>
        <div className="spacer" style={{ minHeight: 48 }} />
        <form
          action={async () => {
            'use server';
            await signIn('google', { redirectTo: `/invite/${encodeURIComponent(token)}` });
          }}
        >
          <button type="submit" className="btn btn-light">
            Continue with Google
          </button>
        </form>
      </main>
    );
  }

  const other = await currentClub(session.user.id);
  if (other) {
    return (
      <main className="screen">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 12 }}>
          <h1 className="display h-page">You already run {other.name}</h1>
          <p className="lede">
            For now an organizer can be in one club. To join {clubName}, sign in with a different Google account.
          </p>
        </div>
        <form
          action={async () => {
            'use server';
            await signOut({ redirectTo: `/invite/${encodeURIComponent(token)}` });
          }}
        >
          <button type="submit" className="btn btn-outline">
            Use another account
          </button>
        </form>
        <Link href="/" className="btn btn-ghost">
          Back to {other.name}
        </Link>
      </main>
    );
  }

  return (
    <main className="screen">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 12 }}>
        <h1 className="display h-page">Join {clubName}</h1>
        <p className="lede">You’ll see and sort the same sessions as the other organizers.</p>
      </div>
      <JoinForm token={token} defaultName={session.user.name?.split(' ')[0] ?? ''} />
      <p className="small" style={{ textAlign: 'center' }}>
        Signed in as {session.user.email}
      </p>
    </main>
  );
}
