import { withErrorCode } from '@platform/sql-client-sqlite-web-shared/rpc';

const NO_STORAGE = 'E_NO_STORAGE';

export function noStorageError(cause?: unknown): Error {
  const error = new Error('This browser keeps no files for the app', { cause });
  error.name = 'NoStorageError';
  return withErrorCode(error, NO_STORAGE);
}

export function isNoStorageError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === NO_STORAGE;
}
