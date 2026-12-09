import NextAuth, { type DefaultSession } from 'next-auth';
import Google from 'next-auth/providers/google';
import { prisma } from './lib/db.ts';
import { userFromGoogle } from './lib/googleUser.ts';

declare module 'next-auth' {
  interface Session {
    user: { id: string } & DefaultSession['user'];
  }
}

// Reads AUTH_SECRET, AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET from the environment.
export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  session: { strategy: 'jwt' },
  callbacks: {
    signIn({ account, profile }) {
      return account?.provider === 'google' && !!profile && userFromGoogle(profile) !== null;
    },
    async jwt({ token, account, profile }) {
      // Only on the first request after signing in: save the user and remember their id.
      if (account && profile) {
        const data = userFromGoogle(profile);
        if (!data) throw new Error('Google account has no verified email');
        const user = await prisma.user.upsert({
          where: { googleId: data.googleId },
          create: data,
          update: { email: data.email, name: data.name },
        });
        token.userId = user.id;
      }
      return token;
    },
    session({ session, token }) {
      if (typeof token.userId === 'string') session.user.id = token.userId;
      return session;
    },
  },
});
