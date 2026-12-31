import { expect, test } from 'bun:test';
import { once } from 'node:events';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { spawnOwned } from '@platform/dev-owner-server/dev-owner-spawn';
import { removeTree } from '@platform/fs-server/remove-tree';
import { withSeedRebuildLock } from '@product/test-world-harness/seed-rebuild-lock';

import { waitForFileLock } from '@product/test-world-harness/stack-lock';

const SEED_LOCK_POLL_LIMIT = 10_000;

// regression: harness-seed-lock-release-race
// regression: harness-seed-release-reclaims-live-waiter
test('one process rebuilds a seed while another waits', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'seed-lock-'));
  try {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let inside = 0;
    let overlap = 0;
    const first = withSeedRebuildLock(dir, 'harness-seed', async () => {
      inside += 1;
      overlap = Math.max(overlap, inside);
      await held;
      inside -= 1;
    });
    for (let poll = 0; inside === 0 && poll < SEED_LOCK_POLL_LIMIT; poll++)
      await Bun.sleep(5);
    const second = withSeedRebuildLock(dir, 'harness-seed', async () => {
      inside += 1;
      overlap = Math.max(overlap, inside);
      inside -= 1;
    });
    expect(inside).toBe(1);
    release();
    await Promise.all([first, second]);
    expect(overlap).toBe(1);
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
  }
});

test('a lock held by a terminated process is released by the OS', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'seed-lock-'));
  const lock = join(dir, 'harness-seed.lock.sqlite');
  const child = spawnOwned(
    'bun',
    [
      '--eval',
      'import { Database } from "bun:sqlite"; const db = new Database(process.argv[1], { create: true }); db.run("BEGIN EXCLUSIVE"); process.stdout.write("held"); await new Promise(() => {});',
      lock,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );
  try {
    await once(present(child.stdout, 'child.stdout'), 'data');
    const exited = once(child, 'exit');
    child.kill('SIGKILL');
    await exited;
    let ran = false;
    await withSeedRebuildLock(dir, 'harness-seed', async () => {
      ran = true;
    });
    expect(ran).toBe(true);
  } finally {
    if (child.exitCode === null && child.signalCode === null)
      child.kill('SIGKILL');
    removeTree(dir, { whenLocked: 'leave' });
  }
});

// regression: harness-seed-lock-missing-cache-dir
test('a checkout with no cache directory still rebuilds its seed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'seed-lock-'));
  const cache = join(dir, '.cache');
  try {
    let ran = false;
    await withSeedRebuildLock(
      cache,
      'harness-seed-wire-isolation',
      async () => {
        ran = true;
      }
    );
    expect(ran).toBe(true);
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
  }
});

test('a failed builder releases its lease for the next rebuild', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'seed-lock-'));
  try {
    await expect(
      withSeedRebuildLock(dir, 'harness-seed', async () => {
        throw new Error('Build interrupted');
      })
    ).rejects.toThrow('Build interrupted');
    let ran = false;
    await withSeedRebuildLock(dir, 'harness-seed', async () => {
      ran = true;
    });
    expect(ran).toBe(true);
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
  }
});

test('invalid lock delays fail before taking a lease and zero wait attempts exactly once', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lock-timeout-'));
  const lock = join(dir, 'file.lock.sqlite');
  const options = { waitMs: 0, retryMs: 10, timeout: 'already in use' };
  try {
    for (const retryMs of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(
        waitForFileLock(lock, { ...options, retryMs })
      ).rejects.toThrow('lock retry interval');
    }
    for (const waitMs of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(
        waitForFileLock(lock, { ...options, waitMs })
      ).rejects.toThrow('lock wait');
    }
    const release = await waitForFileLock(lock, options);
    try {
      await expect(waitForFileLock(lock, options)).rejects.toThrow(
        'already in use'
      );
    } finally {
      release();
    }
    const next = await waitForFileLock(lock, options);
    next();
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
  }
});
