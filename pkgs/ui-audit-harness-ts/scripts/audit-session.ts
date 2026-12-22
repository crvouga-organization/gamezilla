// @io-wall-ok filesystem process
import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export function auditSession(cache: string) {
  mkdirSync(cache, { recursive: true });
  const db = new Database(join(cache, 'audit.sqlite'), { create: true });
  try {
    db.run('PRAGMA busy_timeout=0');
    db.run('BEGIN EXCLUSIVE');
    return {
      [Symbol.dispose]() {
        db.close();
      },
    };
  } catch (error) {
    db.close();
    throw new Error(
      'Cannot acquire the Storybook audit session. Retry after the current audit finishes.',
      { cause: error }
    );
  }
}

export function auditWorkers(requested: string | undefined, available: number) {
  const count = requested === undefined ? 2 : Number(requested);
  if (!Number.isSafeInteger(count) || count < 1)
    throw new Error('Expected a positive integer for --concurrency');
  return Math.min(count, 2, Math.max(1, available - 1));
}

export async function runBrowsers<B extends { close(): Promise<void> }>(
  count: number,
  launch: () => Promise<B>,
  work: (browser: B) => Promise<void>
) {
  const results = await Promise.allSettled(
    Array.from({ length: count }, async () => {
      const browser = await launch();
      try {
        await work(browser);
      } finally {
        await browser.close();
      }
    })
  );
  for (const result of results)
    if (result.status === 'rejected') throw result.reason;
}
