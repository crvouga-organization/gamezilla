import {
  hasExclusiveFileHandles,
  keepsPrivateFiles,
} from '@platform/browser-client/web-private-files';
import { webTabLocks } from '@platform/browser-client/web-tab-locks';
import type { TabLocks } from '@platform/browser-shared/tab-locks';
import type {
  Sqlite3Static,
  WasmDatabase,
} from '@platform/sql-client-sqlite-web-shared/oo1-sql-client';
import { Oo1SqlClient } from '@platform/sql-client-sqlite-web-shared/oo1-sql-client';
import { isLikelyOpfsLockError } from '@platform/sql-client-sqlite-web-shared/open-retry';
import type {
  SqliteWorkerBackend,
  SqliteWorkerOpenedDatabase,
} from '@platform/sql-client-sqlite-web-shared/sqlite-worker-host';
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

export class OpfsSahPoolBackend implements SqliteWorkerBackend {
  private pools = new Map<string, OpfsSahPool>();

  constructor(
    private readonly sqlite3: Sqlite3Static,
    private readonly installPool: InstallOpfsSahPool = async (opts) => {
      const util = await sqlite3.installOpfsSAHPoolVfs(opts);
      await util.reserveMinimumCapacity(INITIAL_POOL_CAPACITY);
      return poolFromSahUtil(util);
    },
    private readonly locks?: TabLocks | null,
    private readonly keepsFiles: () => Promise<boolean> = keepsPrivateFiles
  ) {}

  private async withPoolLock<T>(
    dbName: string,
    run: () => Promise<T>
  ): Promise<T> {
    const lockName = opfsSahPoolLockName(dbName);
    const locks = this.locks === undefined ? webTabLocks() : this.locks;
    if (locks === null) return run();
    return locks.hold(lockName, { ifAvailable: true }, (isMine) => {
      if (!isMine) {
        throw new DOMException(
          `NoModificationAllowedError: OPFS pool for "${dbName}" is busy in another worker`,
          'NoModificationAllowedError'
        );
      }
      return run();
    });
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
    }).catch((error: unknown) => this.explainFailure(error));
    this.pools.set(dbName, util);
    return util;
  }

  private async explainFailure(error: unknown): Promise<never> {
    if (isLikelyOpfsLockError(error) || (await this.keepsFiles())) throw error;
    throw noStorageError(error);
  }

  async open(dbName: string): Promise<SqliteWorkerOpenedDatabase> {
    return this.withPoolLock(dbName, async () => {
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
          util.pauseVfs();
        },
        reopenFromBytes: async (bytes) => {
          await util.importDb(filename, bytes);
          return openDb();
        },
      });
      return { db, persistent: true, vfs: opfsSahPoolVfsName(dbName) };
    });
  }

  async wipe(dbName: string): Promise<void> {
    await this.withPoolLock(dbName, async () => {
      const util = await this.acquirePool(dbName);
      try {
        await util.wipeFiles();
      } finally {
        util.pauseVfs();
      }
    });
  }
}

export function isOpfsSahPoolSupported(): boolean {
  return hasExclusiveFileHandles();
}
