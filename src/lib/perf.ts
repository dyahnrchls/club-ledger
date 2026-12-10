import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * TEMPORARY: logs how many database queries a page's data loading makes and how long it takes.
 * Remove this file, the extension in db.ts and the timed() calls in the pages once the numbers are known.
 */
const current = new AsyncLocalStorage<{ queries: number }>();

/** Called by the Prisma extension in db.ts for every query. */
export function countQuery() {
  const store = current.getStore();
  if (store) store.queries++;
}

/** Runs a page's data loading and logs e.g. "[perf] Home: 9 queries in 182ms". */
export async function timed<T>(label: string, load: () => Promise<T>): Promise<T> {
  const store = { queries: 0 };
  const start = performance.now();
  try {
    return await current.run(store, load);
  } finally {
    console.log(`[perf] ${label}: ${store.queries} ${store.queries === 1 ? "query" : "queries"} in ${Math.round(performance.now() - start)}ms`);
  }
}
