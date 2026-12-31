import type { SqlClient } from '@platform/sql-client-shared/interface';

export type SqlOwner = {
  open: () => Promise<SqlClient>;
  close: () => Promise<void>;
  release: () => void;
  resetStore: () => Promise<void>;
};

function errorText(error: unknown): string {
  return error instanceof Error
    ? `${error.name} ${error.message}`
    : String(error);
}

export function isSqlOwnerCapacityError(error: unknown): boolean {
  return (
    /cannot create file|SAH pool is full/iu.test(errorText(error)) ||
    isFullStorageError(error)
  );
}

const MAX_ERROR_DEPTH = 32;

export function isFullStorageError(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < MAX_ERROR_DEPTH; depth++) {
    if (
      /SQLITE_FULL|disk is full|QuotaExceededError|quota has been exceeded/iu.test(
        errorText(current)
      )
    )
      return true;
    if (!(current instanceof Error)) return false;
    if ('storageFull' in current && current.storageFull === true) return true;
    current = current.cause;
  }
  return false;
}

export function isSqlOwnerWipeWorthyError(error: unknown): boolean {
  const message = errorText(error);
  if (isSqlOwnerCapacityError(error)) return false;
  return (
    /file is not a database/i.test(message) ||
    /not a database/i.test(message) ||
    /database disk image is malformed/i.test(message) ||
    /schema epoch/i.test(message) ||
    /migrateLocalSchema failed/i.test(message) ||
    /ensureDomainTables\/migrate/i.test(message)
  );
}
