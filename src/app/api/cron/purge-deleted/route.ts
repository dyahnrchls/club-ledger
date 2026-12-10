import { prisma } from '../../../../lib/db.ts';
import { purgeDeleted } from '../../../../lib/purge.ts';

/**
 * Called once a day by .github/workflows/purge-deleted.yml: removes sessions deleted more than
 * 30 days ago for good. Needs the CRON_SECRET as a Bearer token.
 */
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return Response.json({ error: 'Not allowed' }, { status: 401 });
  }
  const purged = await purgeDeleted(prisma);
  return Response.json({ purged });
}
