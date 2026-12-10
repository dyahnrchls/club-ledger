import { auth } from '../auth.ts';
import { currentClub } from './club.ts';
import { OpError, type Actor } from './sessionOps.ts';

/** The signed-in organizer and their club, for server actions. */
export async function currentActor(): Promise<Actor & { club: NonNullable<Awaited<ReturnType<typeof currentClub>>> }> {
  const session = await auth();
  if (!session) throw new OpError('You’re signed out. Sign in again.');
  const club = await currentClub(session.user.id);
  if (!club) throw new OpError('Set up your club first.');
  return { userId: session.user.id, clubId: club.id, club };
}

export interface ActionResult {
  error?: string;
  /** The logged change, for the Undo bar. */
  auditId?: string;
  summary?: string;
}

/** Runs a change; a problem the organizer can fix comes back as `error` instead of crashing the page. */
export async function attempt<T extends object>(work: () => Promise<T>): Promise<T & ActionResult> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof OpError) return { error: error.message } as T & ActionResult;
    throw error;
  }
}
