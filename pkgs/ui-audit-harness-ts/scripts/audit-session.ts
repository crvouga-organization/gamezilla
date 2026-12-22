// @io-wall-ok filesystem process
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmdirSync,
} from 'node:fs';
import { join } from 'node:path';

function release(directory: string, owner: string) {
  rmdirSync(owner);
  rmdirSync(directory);
}

function recover(directory: string) {
  if (!lstatSync(directory).isDirectory()) return;
  const files = readdirSync(directory);
  const name = files[0];
  if (files.length !== 1 || !name) return;
  const owner = join(directory, name);
  const pid = /^owner-([1-9]\d{0,8})-[a-zA-Z0-9]{6}$/.exec(name)?.[1];
  if (!pid || !lstatSync(owner).isDirectory()) return;
  try {
    process.kill(Number(pid), 0);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH')
      release(directory, owner);
  }
}

function acquire(directory: string) {
  try {
    mkdirSync(directory);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST'))
      throw error;
    recover(directory);
    mkdirSync(directory);
  }
  try {
    return mkdtempSync(join(directory, 'owner-' + String(process.pid) + '-'));
  } catch (error) {
    rmdirSync(directory);
    throw error;
  }
}

export function auditSession(cache: string) {
  mkdirSync(cache, { recursive: true });
  const directory = join(cache, 'active');
  try {
    const owner = acquire(directory);
    return {
      [Symbol.dispose]() {
        release(directory, owner);
      },
    };
  } catch (error) {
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
