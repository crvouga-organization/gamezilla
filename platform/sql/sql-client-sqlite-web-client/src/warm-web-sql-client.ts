import {
  hasSharedWorkers,
  joinSharedWorker,
} from '@platform/browser-client/web-tab-workers';
import {
  SQL_DB_HOST_PROTOCOL_VERSION,
  sqlDbHostSharedWorkerName,
  sqlDbHostSharedWorkerUrl,
} from '@platform/sql-client-sqlite-web-shared/sql-db-host-protocol';
import { warmSqliteWorker } from './spawn-sqlite-worker';

export const DEFAULT_DB_HOST_SHARED_WORKER_URL = sqlDbHostSharedWorkerUrl();

export function canUseSharedWorker(scope?: {
  readonly SharedWorker?: unknown;
  readonly location?: { readonly protocol?: string };
}): boolean {
  const hasSharedWorker =
    scope !== undefined
      ? typeof scope.SharedWorker !== 'undefined'
      : hasSharedWorkers();
  if (!hasSharedWorker) return false;
  const protocol =
    scope !== undefined
      ? scope.location?.protocol
      : typeof location !== 'undefined'
        ? location.protocol
        : undefined;
  return (
    protocol === undefined || protocol === 'http:' || protocol === 'https:'
  );
}

function warmSharedWorkerHost(
  workerUrl: string,
  protocolVersion: number = SQL_DB_HOST_PROTOCOL_VERSION
): void {
  if (!canUseSharedWorker()) return;
  try {
    joinSharedWorker(
      workerUrl,
      sqlDbHostSharedWorkerName(protocolVersion)
    ).port.close();
  } catch (error: unknown) {
    console.warn(
      '[warmSharedWorkerHost] SharedWorker warm-up failed; the first connect will start it',
      error
    );
  }
}

export function warmWebSqlClient(program?: string): void {
  warmSharedWorkerHost(DEFAULT_DB_HOST_SHARED_WORKER_URL);
  warmSqliteWorker(program);
}
