import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wallNodeFs } from '@pkgs/object-store-node-fs-server-ts/wall-node-fs';
import { readObjectBytes } from '@pkgs/object-store-root-shared-ts/helpers';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import {
  diskCheckpoint,
  startEmulatesPostgres,
} from '@pkgs/postgres-emulates-server-ts/start';
import { SQL } from 'bun';

test('only a missing checkpoint starts empty, a directory at the snapshot path prevents startup', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'postgres-start-'));
  const path = join(dataDir, 'database.pgmm');
  await mkdir(path);
  try {
    await expect(startEmulatesPostgres({ dataDir, port: 0 })).rejects.toThrow(
      'not a regular file'
    );
    expect(await readdir(path)).toEqual([]);
  } finally {
    await rmdir(path);
    await rmdir(dataDir);
  }
});

test('a failed publication leaves the previous checkpoint intact and removes its staging file', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'postgres-save-'));
  const initial = new Uint8Array([1, 2, 3, 4]);
  const replacement = new Uint8Array([5, 6, 7]);
  const checkpoint = diskCheckpoint(dataDir);
  const failed = new Error('injected rename error');
  const interrupted = diskCheckpoint(dataDir, {
    ...wallNodeFs(),
    async rename(path) {
      expect(await wallNodeFs().readFile(path)).toEqual(replacement);
      throw failed;
    },
  });
  try {
    expect(await checkpoint.read()).toBeNull();
    await checkpoint.save(initial);
    const readError = Object.assign(new Error('read failed'), { code: 'EIO' });
    const unreadable = diskCheckpoint(dataDir, {
      ...wallNodeFs(),
      readFile(): Promise<never> {
        return Promise.reject(readError);
      },
    });
    await expect(unreadable.read()).rejects.toBe(readError);
    const noSpace = Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    const partial = diskCheckpoint(dataDir, {
      ...wallNodeFs(),
      async writeFile(path) {
        await wallNodeFs().writeFile(path, replacement.subarray(0, 1));
        throw noSpace;
      },
    });
    await expect(partial.save(replacement)).rejects.toBe(noSpace);
    expect(await readdir(dataDir)).toEqual(['database.pgmm']);
    expect(await checkpoint.read()).toEqual(initial);
    await expect(interrupted.save(replacement)).rejects.toBe(failed);
    expect(await readdir(dataDir)).toEqual(['database.pgmm']);
    expect(await checkpoint.read()).toEqual(initial);
    await checkpoint.save(replacement);
    expect(await checkpoint.read()).toEqual(replacement);
  } finally {
    await unlink(join(dataDir, 'database.pgmm'));
    await rmdir(dataDir);
  }
});

test('failed checkpoint publication can be retried without a second server close or duplicate write', async () => {
  const store = new ObjectStoreImplInMemory();
  const seed = await startEmulatesPostgres({ port: 0, store });
  const original = new SQL({ url: seed.url, max: 1 });
  try {
    await original.unsafe(
      'CREATE TABLE winners (id text PRIMARY KEY, score int4 NOT NULL)'
    );
    await original.unsafe("INSERT INTO winners VALUES ('first',42)");
  } finally {
    await original.close();
    await seed.stop();
  }
  const baseline = await readObjectBytes(store, 'database.pgmm');
  const live = await startEmulatesPostgres({ port: 0, store });
  const writer = new SQL({ url: live.url, max: 1 });
  try {
    await writer.unsafe("INSERT INTO winners VALUES ('second',91)");
    await writer.unsafe('BEGIN');
    await writer.unsafe("DELETE FROM winners WHERE id='first'");
    const failure = new Error('storage unavailable');
    store.armFault(failure);
    const closing = live.stop();
    expect(live.stop()).toBe(closing);
    await expect(closing).rejects.toBe(failure);
    expect(await readObjectBytes(store, 'database.pgmm')).toEqual(baseline);
  } finally {
    await writer.close();
    const retry = live.stop();
    expect(live.stop()).toBe(retry);
    await retry;
    expect(live.stop()).toBe(retry);
  }
  const restored = await startEmulatesPostgres({ port: 0, store });
  const client = new SQL({ url: restored.url, max: 1 });
  try {
    expect([
      ...(await client.unsafe<{ id: string; score: number }[]>(
        'SELECT id,score FROM winners ORDER BY id'
      )),
    ]).toEqual([
      { id: 'first', score: 42 },
      { id: 'second', score: 91 },
    ]);
    await expect(
      client.unsafe("INSERT INTO winners VALUES ('second',1)")
    ).rejects.toThrow();
  } finally {
    await client.close();
    await restored.stop();
  }
});

test('a truncated disk checkpoint fails closed and an intact backup recovers the last commit', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'postgres-recover-'));
  const path = join(dataDir, 'database.pgmm');
  const fs = wallNodeFs();
  try {
    const handle = await startEmulatesPostgres({ dataDir, port: 0 });
    const connection = new SQL({ url: handle.url, max: 1 });
    try {
      await connection.unsafe('CREATE TABLE receipts (id TEXT PRIMARY KEY)');
      await connection.unsafe("INSERT INTO receipts VALUES ('backup-42')");
    } finally {
      await connection.close();
      await handle.stop();
    }
    const bytes = await fs.readFile(path);
    const partial = bytes.subarray(0, Math.trunc(bytes.length / 2));
    await fs.writeFile(path, partial);
    await expect(startEmulatesPostgres({ dataDir, port: 0 })).rejects.toThrow();
    expect(await fs.readFile(path)).toEqual(partial);
    await diskCheckpoint(dataDir).save(bytes);
    const recovered = await startEmulatesPostgres({ dataDir, port: 0 });
    const reader = new SQL({ url: recovered.url, max: 1 });
    try {
      expect([
        ...(await reader.unsafe<{ id: string }[]>('SELECT id FROM receipts')),
      ]).toEqual([{ id: 'backup-42' }]);
    } finally {
      await reader.close();
      await recovered.stop();
    }
  } finally {
    await fs.rm(path, { force: true });
    await rmdir(dataDir);
  }
});
