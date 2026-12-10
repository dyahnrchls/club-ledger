'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth } from '../../auth.ts';
import { prisma } from '../../lib/db.ts';
import { currentClub } from '../../lib/club.ts';
import { inviteExpiry, newInviteToken, parseHolderName } from '../../lib/invites.ts';

export interface CreateInviteState {
  token?: string;
  expiresAt?: string;
  error?: string;
}

/** Any organizer of the club can make a one-time link for another organizer. */
export async function createInvite(_prev: CreateInviteState): Promise<CreateInviteState> {
  const session = await auth();
  if (!session) redirect('/');
  const club = await currentClub(session.user.id);
  if (!club) redirect('/setup');

  try {
    const invite = await prisma.invite.create({
      data: { clubId: club.id, token: newInviteToken(), expiresAt: inviteExpiry(new Date()) },
    });
    return { token: invite.token, expiresAt: invite.expiresAt.toISOString() };
  } catch (error) {
    console.error('createInvite failed', error);
    return { error: 'Couldn’t make a link. Check your connection and try again.' };
  }
}

export interface AcceptInviteState {
  holderName?: string;
  error?: string;
  formError?: string;
}

class InviteGone extends Error {}

export async function acceptInvite(_prev: AcceptInviteState, formData: FormData): Promise<AcceptInviteState> {
  const token = String(formData.get('token') ?? '');
  const session = await auth();
  if (!session) redirect(`/invite/${encodeURIComponent(token)}`);
  const userId = session.user.id;

  const holderName = String(formData.get('holderName') ?? '');
  const parsed = parseHolderName(holderName);
  if (!parsed.ok) return { holderName, error: parsed.error };

  // One club per organizer for now: the page already explains this, this guards double submits.
  if (await currentClub(userId)) redirect('/');

  try {
    await prisma.$transaction(async (tx) => {
      const now = new Date();
      const invite = await tx.invite.findUnique({ where: { token } });
      // Claim it in one step, so two people opening the same link can't both join.
      const claimed = await tx.invite.updateMany({
        where: { token, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (!invite || claimed.count === 0) throw new InviteGone();
      await tx.clubOrganizer.create({ data: { clubId: invite.clubId, userId, role: 'ORGANIZER' } });
      // Where transfers to this organizer are sorted.
      // Reuse it if one already exists (e.g. made by an import), so it doesn't show up twice.
      const name = `${parsed.name} · transfer`;
      const existing = await tx.holder.findFirst({
        where: { clubId: invite.clubId, name: { equals: name, mode: 'insensitive' } },
      });
      if (!existing) await tx.holder.create({ data: { clubId: invite.clubId, name } });
    });
  } catch (error) {
    if (error instanceof InviteGone) {
      return { holderName, formError: 'This link was already used or has expired. Ask for a new one.' };
    }
    console.error('acceptInvite failed', error);
    return { holderName, formError: 'Couldn’t join the club. Check your connection and try again.' };
  }
  revalidatePath('/');
  redirect('/');
}
