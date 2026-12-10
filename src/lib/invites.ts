import { randomBytes } from 'node:crypto';

/** How long an invite link works before it has to be made again. */
export const INVITE_DAYS = 7;

/** A long random token for the link. Unguessable, safe in a URL. */
export function newInviteToken(): string {
  return randomBytes(24).toString('base64url');
}

export function inviteExpiry(now: Date): Date {
  return new Date(now.getTime() + INVITE_DAYS * 24 * 60 * 60 * 1000);
}

export type InviteStatus = 'valid' | 'used' | 'expired';

/** Each link adds one organizer, once. */
export function inviteStatus(invite: { usedAt: Date | null; expiresAt: Date }, now: Date): InviteStatus {
  if (invite.usedAt) return 'used';
  if (invite.expiresAt.getTime() <= now.getTime()) return 'expired';
  return 'valid';
}

/** The name players see when sorting transfers to this organizer, same rules as at club setup. */
export function parseHolderName(raw: string): { ok: true; name: string } | { ok: false; error: string } {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, error: 'Add the name players know you by.' };
  if (name.length > 30) return { ok: false, error: 'Keep it under 30 characters.' };
  return { ok: true, name };
}
