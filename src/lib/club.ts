import { prisma } from './db.ts';

/** The club this organizer runs. For now an organizer has one club: the first they joined. */
export function currentClub(userId: string) {
  return prisma.club.findFirst({
    where: { organizers: { some: { userId } } },
    orderBy: { createdAt: 'asc' },
  });
}
