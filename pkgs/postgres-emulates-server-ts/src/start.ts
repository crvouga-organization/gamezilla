// @io-wall-ok random
import { dirname, join, resolve } from 'node:path';
import { wallNodeFs } from '@pkgs/object-store-node-fs-server-ts/wall-node-fs';
import { readObjectBytes } from '@pkgs/object-store-root-shared-ts/helpers';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import {
  databaseUrlFor,
  POSTGRES_DATABASE,
  POSTGRES_PORT,
} from '@pkgs/postgres-local-shared-ts/ports';
import { Database, Snapshot } from 'emulates/postgres';
import { type ServeOptions, serve } from 'emulates/postgres/wire';

export type EmulatesPostgresHandle = {
  readonly url: string;
  readonly port: number;
  stop(): Promise<void>;
};

export type StartEmulatesPostgresOptions = {
  readonly port?: number;
  readonly dataDir?: string;
  readonly store?: ObjectStore;
  readonly onLog?: ServeOptions['onLog'];
};

const RETAINED_CHECKPOINTS = 1;

const KEY = 'database.pgmm';

type Checkpoint = {
  read(): Promise<Uint8Array | null>;
  save(bytes: Uint8Array): Promise<void>;
};

function objectCheckpoint(store: ObjectStore): Checkpoint {
  return {
    read: () => readObjectBytes(store, KEY),
    save: (bytes) => store.put(KEY, bytes, 'application/octet-stream'),
  };
}

export function diskCheckpoint(dataDir: string, fs = wallNodeFs()): Checkpoint {
  if (!dataDir.trim())
    throw new Error('Postgres checkpoint directory is empty');
  const path = resolve(dataDir, KEY);
  return {
    async read() {
      try {
        const state = await fs.stat(path);
        if (!state.isFile())
          throw new Error('Postgres checkpoint is not a regular file');
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'ENOENT'
        )
          return null;
        throw error;
      }
      return fs.readFile(path);
    },
    async save(bytes) {
      await fs.mkdir(dirname(path), { recursive: true });
      const temporary = path + '.' + crypto.randomUUID() + '.tmp';
      try {
        await fs.writeFile(temporary, bytes);
        await fs.rename(temporary, path);
      } finally {
        await fs.rm(temporary, { force: true });
      }
    },
  };
}

export function openEmulatesDatabase(bytes: Uint8Array | null): Database {
  const options = { maxCheckpoints: RETAINED_CHECKPOINTS };
  return bytes === null
    ? new Database(options)
    : Snapshot.decode(bytes).open(options);
}

export async function startEmulatesPostgres(
  options: StartEmulatesPostgresOptions = {}
): Promise<EmulatesPostgresHandle> {
  const dataDir = options.dataDir ?? join(import.meta.dirname, '../data');
  const checkpoint =
    options.store === undefined
      ? diskCheckpoint(dataDir)
      : objectCheckpoint(options.store);
  const bytes = await checkpoint.read();
  const database = openEmulatesDatabase(bytes);
  const server = await serve({
    database,
    url: databaseUrlFor(options.port ?? POSTGRES_PORT),
    ...(options.onLog === undefined ? {} : { onLog: options.onLog }),
  }).catch((error: unknown) => {
    database.close();
    throw error;
  });
  let stopping: Promise<void> | undefined;
  let pending: Uint8Array | undefined;
  async function stopAndSave() {
    if (pending === undefined) {
      await server.close();
      try {
        pending = server.snapshot(POSTGRES_DATABASE).encode();
      } finally {
        server.getDatabase(POSTGRES_DATABASE).close();
      }
    }
    try {
      await checkpoint.save(pending);
      pending = undefined;
    } catch (error) {
      stopping = undefined;
      throw error;
    }
  }
  return {
    url: server.connectionString,
    port: server.port,
    stop() {
      stopping ??= stopAndSave();
      return stopping;
    },
  };
}
