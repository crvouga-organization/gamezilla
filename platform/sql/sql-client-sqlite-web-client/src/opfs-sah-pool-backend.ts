import { assert } from '@platform/assert-shared/singleton';
import {
  hasExclusiveFileHandles,
  keepsPrivateFiles,
} from '@platform/browser-client/web-private-files';
import { webTabLocks } from '@platform/browser-client/web-tab-locks';
import type { TabLocks } from '@platform/browser-shared/tab-locks';
import type { Timers } from '@platform/clock-shared/types';
import type {
  Sqlite3Static,
  WasmDatabase,
} from '@platform/sql-client-sqlite-web-shared/oo1-sql-client';
import { Oo1SqlClient } from '@platform/sql-client-sqlite-web-shared/oo1-sql-client';
import { isLikelyOpfsLockError } from '@platform/sql-client-sqlite-web-shared/open-retry';
import { isFullStorageError } from '@platform/sql-client-sqlite-web-shared/sql-owner';
import type {
  SqliteWorkerBackend,
  SqliteWorkerOpenedDatabase,
} from '@platform/sql-client-sqlite-web-shared/sqlite-worker-host';
import {
  createWalFolding,
  type WalFolding,
} from '@platform/sql-client-sqlite-web-shared/wal-folding';
import { assertDatabaseName } from '@platform/sql-shared/assert-database-name';
import { noStorageError } from './no-storage-error';

type SahPoolUtil = Awaited<ReturnType<Sqlite3Static['installOpfsSAHPoolVfs']>>;

export type OpfsSahPool = {
  readonly openDb: (filename: string) => WasmDatabase;
  readonly pauseVfs: () => void;
  readonly unpauseVfs: () => Promise<void>;
  readonly importDb: (filename: string, bytes: Uint8Array) => Promise<unknown>;
  readonly wipeFiles: () => Promise<void>;
};

export type InstallOpfsSahPool = (
  opts: Parameters<Sqlite3Static['installOpfsSAHPoolVfs']>[0]
) => Promise<OpfsSahPool>;

function poolFromSahUtil(util: SahPoolUtil): OpfsSahPool {
  return {
    openDb: (filename) => new util.OpfsSAHPoolDb(filename),
    pauseVfs: () => {
      util.pauseVfs();
    },
    unpauseVfs: async () => {
      await util.unpauseVfs();
    },
    importDb: (filename, bytes) => util.importDb(filename, bytes),
    wipeFiles: () => util.wipeFiles(),
  };
}

export const OPFS_SAH_POOL_ROOT = '/sqlite-web';

const INITIAL_POOL_CAPACITY = 6;

export const EARLIER_OWNER_WAIT_MS = 1_000;

function opfsSahPoolDirectory(dbName: string): string {
  assertDatabaseName(dbName);
  return `${OPFS_SAH_POOL_ROOT}/${dbName}`;
}

function opfsSahPoolVfsName(dbName: string): string {
  assertDatabaseName(dbName);
  return `sahpool-${dbName}`;
}

function opfsSahPoolLockName(dbName: string): string {
  assertDatabaseName(dbName);
  return `opfs-sahpool:${dbName}`;
}

function poolDbFilename(dbName: string): string {
  return `/${dbName}.sqlite3`;
}

function poolBusyError(dbName: string): DOMException {
  return new DOMException(
    `NoModificationAllowedError: OPFS pool for "${dbName}" is busy in another worker`,
    'NoModificationAllowedError'
  );
}

function waitForEarlierOwner(
  locks: TabLocks | null,
  timers: Timers,
  dbName: string
): Promise<() => void> {
  if (locks === null) return Promise.resolve(() => undefined);
  const taken = Promise.withResolvers<() => void>();
  const patience = new AbortController();
  const timer = timers.setTimeout(
    () => patience.abort(poolBusyError(dbName)),
    EARLIER_OWNER_WAIT_MS
  );
  locks
    .hold(opfsSahPoolLockName(dbName), { signal: patience.signal }, () => {
      timers.clearTimeout(timer);
      return new Promise<void>(taken.resolve);
    })
    .catch(taken.reject);
  return taken.promise;
}

export async function explainPoolFailure(
  error: unknown,
  keepsFiles: () => Promise<boolean> = keepsPrivateFiles
): Promise<never> {
  if (
    isLikelyOpfsLockError(error) ||
    isFullStorageError(error) ||
    (await keepsFiles())
  )
    throw error;
  throw noStorageError(error);
}

export class OpfsSahPoolBackend implements SqliteWorkerBackend {
  private pools = new Map<string, OpfsSahPool>();
  private readonly held = new Map<string, () => void>();
  readonly walFolding: WalFolding;

  constructor(
    private readonly sqlite3: Sqlite3Static,
    private readonly timers: Timers,
    private readonly installPool: InstallOpfsSahPool = async (opts) => {
      const util = await sqlite3.installOpfsSAHPoolVfs(opts);
      await util.reserveMinimumCapacity(INITIAL_POOL_CAPACITY);
      return poolFromSahUtil(util);
    },
    private readonly locks: TabLocks | null = webTabLocks()
  ) {
    assert.defined(timers, 'the pool waits and folds its log on timers');
    this.walFolding = createWalFolding(timers);
  }

  private async acquirePool(dbName: string): Promise<OpfsSahPool> {
    const existing = this.pools.get(dbName);
    if (existing !== undefined) {
      await existing.unpauseVfs();
      return existing;
    }
    const util = await this.installPool({
      directory: opfsSahPoolDirectory(dbName),
      name: opfsSahPoolVfsName(dbName),
      initialCapacity: INITIAL_POOL_CAPACITY,
      clearOnInit: false,
      preserveOnInitFailure: true,
    }).catch((error: unknown) => explainPoolFailure(error));
    this.pools.set(dbName, util);
    return util;
  }

  private async holdPool(dbName: string): Promise<void> {
    if (this.held.has(dbName)) return;
    this.held.set(
      dbName,
      await waitForEarlierOwner(this.locks, this.timers, dbName)
    );
  }

  private letGo(dbName: string): void {
    const release = this.held.get(dbName);
    this.held.delete(dbName);
    release?.();
  }

  async open(dbName: string): Promise<SqliteWorkerOpenedDatabase> {
    await this.holdPool(dbName);
    try {
      return await this.openPool(dbName);
    } catch (error: unknown) {
      this.letGo(dbName);
      throw error;
    }
  }

  private async openPool(dbName: string): Promise<SqliteWorkerOpenedDatabase> {
    const util = await this.acquirePool(dbName);
    const filename = poolDbFilename(dbName);
    const openDb = (): WasmDatabase => {
      const handle = util.openDb(filename);
      try {
        handle.exec(
          'PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-16384'
        );
        return handle;
      } catch (error) {
        handle.close();
        util.pauseVfs();
        throw error;
      }
    };
    const db = new Oo1SqlClient({
      sqlite3: this.sqlite3,
      db: openDb(),
      onDisconnect: () => {
        try {
          util.pauseVfs();
        } finally {
          this.letGo(dbName);
        }
      },
      reopenFromBytes: async (bytes) => {
        await util.importDb(filename, bytes);
        return openDb();
      },
    });
    return { db, persistent: true, vfs: opfsSahPoolVfsName(dbName) };
  }

  async wipe(dbName: string): Promise<void> {
    await this.holdPool(dbName);
    try {
      const util = await this.acquirePool(dbName);
      try {
        await util.wipeFiles();
      } finally {
        util.pauseVfs();
      }
    } finally {
      this.letGo(dbName);
    }
  }
}

export function isOpfsSahPoolSupported(): boolean {
  return hasExclusiveFileHandles();
}
