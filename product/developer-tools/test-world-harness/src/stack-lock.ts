// @io-wall-ok timers
import { Database } from 'bun:sqlite';
import { assert } from '@platform/assert-shared/singleton';
import { stackManifestPath } from './stack-manifest';

const SLEEP_MS = 100;

function busy(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'SQLITE_BUSY'
  );
}

const MAX_LOCK_ATTEMPTS = 1_000_000;

export function tryHoldFileLock(path: string): (() => void) | null {
  const db = new Database(path, { create: true });
  try {
    db.run('PRAGMA busy_timeout=0');
    db.run('BEGIN EXCLUSIVE');
    return releaser(db);
  } catch (error) {
    db.close();
    if (busy(error)) return null;
    throw error;
  }
}

export async function waitForFileLock(
  path: string,
  options: {
    readonly waitMs: number;
    readonly retryMs: number;
    readonly timeout: string;
  }
): Promise<() => void> {
  const { waitMs, retryMs } = options;
  assert.ok(
    Number.isFinite(retryMs) && retryMs > 0,
    'lock retry interval must be positive and finite',
    { retryMs }
  );
  assert.ok(
    Number.isFinite(waitMs) && waitMs >= 0,
    'lock wait must be nonnegative and finite',
    { waitMs }
  );
  const lastAttempt = Math.ceil(waitMs / retryMs);
  for (let attempt = 0; attempt < MAX_LOCK_ATTEMPTS; attempt++) {
    const release = tryHoldFileLock(path);
    if (release !== null) return release;
    if (attempt >= lastAttempt) break;
    await new Promise<void>((resolve) => setTimeout(resolve, retryMs));
  }
  throw new Error(options.timeout);
}

export async function holdStackLock(
  name: string,
  maxWaitMs: number
): Promise<() => void> {
  const manifest = stackManifestPath();
  if (manifest === null) return () => undefined;
  const path = `${manifest}.${name}.lock.sqlite`;
  return waitForFileLock(path, {
    waitMs: maxWaitMs,
    retryMs: SLEEP_MS,
    timeout: `waited ${String(maxWaitMs)}ms for another run to release ${name}`,
  });
}

function releaser(db: Database): () => void {
  let released = false;
  return () => {
    if (released) return;
    released = true;
    db.close();
  };
}
