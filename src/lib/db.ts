import { PrismaClient, type Prisma } from '@prisma/client';
import { countQuery } from './perf.ts';

/** A Prisma client that counts its queries for the page timings in perf.ts (temporary). */
export function createClient(options?: Prisma.PrismaClientOptions) {
  return new PrismaClient(options).$extends({
    query: {
      $allOperations({ args, query }) {
        countQuery();
        return query(args);
      },
    },
  });
}

export type Db = ReturnType<typeof createClient>;

// Reuse one client across hot reloads in development.
const globalForPrisma = globalThis as unknown as { prisma?: Db };

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
