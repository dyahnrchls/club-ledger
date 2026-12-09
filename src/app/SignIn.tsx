import { signIn } from '../auth.ts';

export function SignIn() {
  return (
    <main className="screen dark">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="#F97316" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="M2 12h20" />
          <path d="M12 2v20" />
          <path d="M5 5c3 3 3 11 0 14" />
          <path d="M19 5c-3 3-3 11 0 14" />
        </svg>
        <h1 className="display h-hero">
          Run the club,
          <br />
          skip the math.
        </h1>
        <p className="lede">Who came, who paid, and how much is in the kas, after every session.</p>
      </div>

      <div className="spacer" style={{ minHeight: 48 }} />

      <form
        action={async () => {
          'use server';
          await signIn('google', { redirectTo: '/' });
        }}
      >
        <button type="submit" className="btn btn-light">
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.5 5.5 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.8z" />
            <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
            <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.3a12 12 0 0 0 0 10.8l4-3.1z" />
            <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" />
          </svg>
          Continue with Google
        </button>
      </form>
      <p className="small" style={{ textAlign: 'center', marginTop: 14 }}>
        Organizers only. Players don’t need an account.
      </p>
    </main>
  );
}
