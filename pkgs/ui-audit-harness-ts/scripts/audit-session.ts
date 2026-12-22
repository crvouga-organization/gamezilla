// @io-wall-ok filesystem process random
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';

function release(directory: string, owner: string) {
  unlinkSync(join(directory, owner));
  try {
    rmdirSync(directory);
  } catch (error) {
    if (
      !(
        error instanceof Error &&
        'code' in error &&
        ['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(String(error.code))
      )
    )
      throw error;
  }
}

function recover(directory: string) {
  if (!lstatSync(directory).isDirectory()) return;
  const files = readdirSync(directory);
  const owner = files[0];
  if (files.length !== 1 || !owner) return;
  const pid = /^owner-([1-9]\d{0,8})-[a-zA-Z0-9]{6}$/.exec(owner)?.[1];
  if (!pid || !lstatSync(join(directory, owner)).isFile()) return;
  try {
    process.kill(Number(pid), 0);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH')
      release(directory, owner);
  }
}

export function auditSession(cache: string) {
  mkdirSync(cache, { recursive: true });
  const directory = join(cache, 'active');
  const staging = mkdtempSync(
    join(cache, 'owner-' + String(process.pid) + '-')
  );
  const owner = basename(staging);
  writeFileSync(join(staging, owner), '');
  try {
    try {
      renameSync(staging, directory);
    } catch {
      recover(directory);
      renameSync(staging, directory);
    }
  } catch (error) {
    release(staging, owner);
    throw new Error(
      'Cannot acquire the Storybook audit session. Retry after the current audit finishes.',
      { cause: error }
    );
  }
  return {
    [Symbol.dispose]() {
      release(directory, owner);
    },
  };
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
