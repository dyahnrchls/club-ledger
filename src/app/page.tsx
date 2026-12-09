import { auth, signIn, signOut } from '../auth.ts';

export default async function Home() {
  const session = await auth();

  if (!session) {
    return (
      <main>
        <h1>Club Ledger</h1>
        <form
          action={async () => {
            'use server';
            await signIn('google', { redirectTo: '/' });
          }}
        >
          <button type="submit">Sign in with Google</button>
        </form>
      </main>
    );
  }

  return (
    <main>
      <h1>Club Ledger</h1>
      <p>Signed in as {session.user.name} ({session.user.email})</p>
      <form
        action={async () => {
          'use server';
          await signOut({ redirectTo: '/' });
        }}
      >
        <button type="submit">Sign out</button>
      </form>
    </main>
  );
}
