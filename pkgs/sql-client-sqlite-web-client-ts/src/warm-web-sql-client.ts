// @io-wall-ok process
import {
  SQL_DB_HOST_PROTOCOL_VERSION,
  sqlDbHostSharedWorkerName,
  sqlDbHostSharedWorkerUrl,
} from '@pkgs/sql-client-sqlite-web-shared-ts/sql-db-host-protocol';
import { warmSqliteWorker } from './spawn-sqlite-worker';

export const DEFAULT_DB_HOST_SHARED_WORKER_URL = sqlDbHostSharedWorkerUrl();

export function canUseSharedWorker(scope?: {
  readonly SharedWorker?: unknown;
  readonly location?: { readonly protocol?: string };
}): boolean {
  const hasSharedWorker =
    scope !== undefined
      ? typeof scope.SharedWorker !== 'undefined'
      : typeof SharedWorker !== 'undefined';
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

export function warmSharedWorkerHost(
  workerUrl: string,
  protocolVersion: number = SQL_DB_HOST_PROTOCOL_VERSION
): void {
  if (!canUseSharedWorker()) return;
  try {
    new SharedWorker(workerUrl, {
      name: sqlDbHostSharedWorkerName(protocolVersion),
      type: 'module',
    }).port.close();
  } catch (error: unknown) {
    console.warn(
      '[warmSharedWorkerHost] SharedWorker warm-up failed; the first connect will start it',
      error
    );
  }
}

export function warmWebSqlClient(): void {
  warmSharedWorkerHost(DEFAULT_DB_HOST_SHARED_WORKER_URL);
  warmSqliteWorker();
}
