/** The fields Google sends back after sign-in that we care about. */
export interface GoogleProfile {
  sub?: string | null;
  email?: string | null;
  email_verified?: boolean | null;
  name?: string | null;
}

export interface NewUser {
  googleId: string;
  email: string;
  name: string;
}

/**
 * Turns a Google profile into the fields of our User row.
 * Returns null when the account can't be trusted (no id, or an unverified email).
 */
export function userFromGoogle(profile: GoogleProfile): NewUser | null {
  const googleId = profile.sub?.trim();
  const email = profile.email?.trim().toLowerCase();
  if (!googleId || !email || profile.email_verified !== true) return null;
  const name = profile.name?.trim() || email.split('@')[0]!;
  return { googleId, email, name };
}
