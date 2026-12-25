import { webPrivateFiles } from '@platform/browser-client/web-private-files';
import { webTabChannels } from '@platform/browser-client/web-tab-channels';
import {
  hasSharedWorkers,
  joinSharedWorker,
} from '@platform/browser-client/web-tab-workers';
import type { Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  openWithWaitRetry,
  sleepMs,
} from '@platform/sql-client-sqlite-web-shared/open-retry';
import { createRpcIdFactory } from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  SQL_DB_HOST_PROTOCOL_VERSION,
  sqlDbHostSharedWorkerName,
} from '@platform/sql-client-sqlite-web-shared/sql-db-host-protocol';
import type { SqlOwner } from '@platform/sql-client-sqlite-web-shared/sql-owner';
import { isSqlOwnerWipeWorthyError } from '@platform/sql-client-sqlite-web-shared/sql-owner';
import { OPFS_SAH_POOL_ROOT } from './opfs-sah-pool-backend';

import { DEFAULT_DB_HOST_SHARED_WORKER_URL } from './warm-web-sql-client';

export { DEFAULT_DB_HOST_SHARED_WORKER_URL };

const FORCE_RELEASE_WAIT_MS = 5_000;

const PREPARE_WIPE_ACK_MS = 2_000;

const CLOSE_LOCAL_BUDGET_MS = 1_500;

const nextWipeRequestId = createRpcIdFactory('wipe');

function closeLogged(logger: Logger, message: string, close: () => void): void {
  try {
    close();
  } catch (error: unknown) {
    logger.warn(message, { error: String(error) });
  }
}

export async function forceReleaseSharedWorkerOwners(args: {
  readonly timers: Timers;
  readonly logger: Logger;
  readonly sharedWorkerUrl?: string;
  readonly protocolVersion?: number;
}): Promise<boolean> {
  if (!hasSharedWorkers()) {
    return false;
  }
  try {
    const worker = joinSharedWorker(
      args.sharedWorkerUrl ?? DEFAULT_DB_HOST_SHARED_WORKER_URL,
      sqlDbHostSharedWorkerName(
        args.protocolVersion ?? SQL_DB_HOST_PROTOCOL_VERSION
      )
    );
    const port = worker.port;
    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        closeLogged(args.logger, 'failed to close the release port', () =>
          port.close()
        );
        resolve(ok);
      };
      port.onmessage = (event: MessageEvent<{ ok?: boolean; id?: string }>) => {
        const data = event.data;
        if (data?.ok === true && data.id === 'force-release-all') {
          done(true);
        }
      };
      port.start();
      port.postMessage({
        id: 'force-release-all',
        type: 'force-release-all',
      });
      args.timers.setTimeout(() => done(false), FORCE_RELEASE_WAIT_MS);
    });
  } catch {
    return false;
  }
}

async function notifyPeersToDropHandles(
  timers: Timers,
  wipeChannel: string,
  logger: Logger
): Promise<void> {
  const channel = webTabChannels()?.open(wipeChannel);
  if (channel === undefined) return;
  const requestId = nextWipeRequestId();
  try {
    channel.post({ type: 'prepare-wipe', requestId });
    await sleepMs(timers, PREPARE_WIPE_ACK_MS);
  } finally {
    closeLogged(logger, 'failed to close the wipe channel', () =>
      channel.close()
    );
  }
}

async function closeLocalBudgeted(
  timers: Timers,
  closeLocal: () => Promise<void>,
  logger: Logger
): Promise<void> {
  try {
    await Promise.race([closeLocal(), sleepMs(timers, CLOSE_LOCAL_BUDGET_MS)]);
  } catch (error: unknown) {
    logger.warn('local database close failed during recovery', {
      error: String(error),
    });
  }
}

export async function wipeOpfsSahPoolStores(): Promise<void> {
  const openRoot = webPrivateFiles();
  if (openRoot === null) return;
  const root = await openRoot();
  const dirName = OPFS_SAH_POOL_ROOT.replace(/^\//, '');
  try {
    await root.removeEntry(dirName, { recursive: true });
  } catch (error: unknown) {
    if (!(error instanceof Error) || error.name !== 'NotFoundError') {
      throw error;
    }
  }
}

export type RunWebOpfsRecoveryOptions = {
  readonly timers: Timers;
  readonly logger: Logger;
  readonly wipeChannel: string;
  readonly returnTo?: string;
  readonly closeLocal?: () => Promise<void>;
  readonly sharedWorkerUrl?: string;
};

export async function runWebOpfsRecoveryAndReload(
  opts: RunWebOpfsRecoveryOptions
): Promise<void> {
  await notifyPeersToDropHandles(opts.timers, opts.wipeChannel, opts.logger);
  await forceReleaseSharedWorkerOwners({
    timers: opts.timers,
    logger: opts.logger,
    sharedWorkerUrl: opts.sharedWorkerUrl ?? DEFAULT_DB_HOST_SHARED_WORKER_URL,
    protocolVersion: SQL_DB_HOST_PROTOCOL_VERSION,
  });
  if (opts.closeLocal !== undefined) {
    await closeLocalBudgeted(opts.timers, opts.closeLocal, opts.logger);
  }
  await wipeOpfsSahPoolStores();
  if (typeof window !== 'undefined' && typeof window.location !== 'undefined') {
    window.location.reload();
    await new Promise<void>(() => {});
  }
}

export async function openSqlOwnerWithRecovery(args: {
  readonly dbName: string;
  readonly owner: SqlOwner;
  readonly timers: Timers;
  readonly logger: Logger;
  readonly migrate: (client: SqlClient) => Promise<void>;
  readonly signal?: AbortSignal;
}): Promise<SqlClient> {
  const open = () =>
    openWithWaitRetry({
      databaseName: args.dbName,
      timers: args.timers,
      logger: args.logger,
      ...(args.signal === undefined ? {} : { signal: args.signal }),
      openOnce: async () => {
        args.signal?.throwIfAborted();
        try {
          const client = await args.owner.open();
          await args.migrate(client);
          args.signal?.throwIfAborted();
          return client;
        } catch (error: unknown) {
          await args.owner.close();
          throw error;
        }
      },
    });
  try {
    return await open();
  } catch (error: unknown) {
    await args.owner.close();
    args.signal?.throwIfAborted();
    if (!isSqlOwnerWipeWorthyError(error)) throw error;
    await args.owner.resetStore();
    return open();
  }
}
