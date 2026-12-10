'use server';

import { redirect } from 'next/navigation';
import { auth } from '../../auth.ts';
import { prisma } from '../../lib/db.ts';
import { currentClub } from '../../lib/club.ts';
import { parseClubForm, type ClubField } from '../../lib/clubForm.ts';

export interface SetupState {
  errors?: Partial<Record<ClubField, string>>;
  values?: Partial<Record<ClubField, string>>;
  formError?: string;
}

const FIELDS: ClubField[] = ['name', 'holderName', 'memberPrice', 'reclubPrice', 'fixedCost'];

export async function createClub(_prev: SetupState, formData: FormData): Promise<SetupState> {
  const session = await auth();
  if (!session) redirect('/');
  const userId = session.user.id;

  const values = Object.fromEntries(
    FIELDS.map((f) => [f, String(formData.get(f) ?? '')]),
  ) as Record<ClubField, string>;
  const result = parseClubForm(values);
  if (!result.ok) return { errors: result.errors, values };

  // Submitted twice (double tap, back button): keep the club that already exists.
  if (await currentClub(userId)) redirect('/');

  const { holderName, ...club } = result.data;
  try {
    await prisma.club.create({
      data: {
        ...club,
        organizers: { create: { userId, role: 'OWNER' } },
        // Where payments land when sorting: this organizer's account, and a cash box.
        holders: { create: [{ name: `${holderName} · transfer` }, { name: 'Cash', kind: 'CASH' }] },
      },
    });
  } catch (error) {
    console.error('createClub failed', error);
    return { values, formError: 'Couldn’t save the club. Check your connection and try again.' };
  }
  redirect('/');
}
