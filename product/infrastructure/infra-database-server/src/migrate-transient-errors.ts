import { isTransientPingError } from '@platform/sql-client-postgres-server/ping';

const MAX_ERROR_NODES = 16;

function errorCode(error: Error): string | undefined {
  if (!('code' in error)) return undefined;
  const code = error.code;
  return typeof code === 'string' ? code : undefined;
}

function isPostgresConnectionLimitError(error: Error): boolean {
  const msg = error.message.toLowerCase();
  if (
    msg.includes('too many clients') ||
    msg.includes('remaining connection slots')
  ) {
    return true;
  }
  return errorCode(error) === '53300';
}

function isPostgresDeadlockError(error: Error): boolean {
  if (errorCode(error) === '40P01') return true;
  return error.message.toLowerCase().includes('deadlock detected');
}

function isPostgresLockTimeoutError(error: Error): boolean {
  if (errorCode(error) === '55P03') return true;
  const msg = error.message.toLowerCase();
  return (
    msg.includes('lock timeout') ||
    msg.includes('canceling statement due to lock')
  );
}

function isSinglePostgresTransientMigrateError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    isPostgresConnectionLimitError(error) ||
    isPostgresDeadlockError(error) ||
    isPostgresLockTimeoutError(error) ||
    isTransientPingError(error)
  );
}

export function isPostgresTransientMigrateError(error: unknown): boolean {
  const stack: unknown[] = [error];
  for (let seen = 0; seen < MAX_ERROR_NODES; seen++) {
    if (stack.length === 0) return true;
    const current = stack.pop();
    if (current instanceof AggregateError) {
      if (current.errors.length === 0) return false;
      for (const entry of current.errors) stack.push(entry);
      continue;
    }
    if (!isSinglePostgresTransientMigrateError(current)) return false;
  }
  return stack.length === 0;
}

function findFirstRetryReason(error: unknown): string | undefined {
  const stack: unknown[] = [error];
  for (let seen = 0; seen < MAX_ERROR_NODES; seen++) {
    if (stack.length === 0) return undefined;
    const current = stack.pop();
    if (current instanceof AggregateError) {
      for (let i = current.errors.length - 1; i >= 0; i--) {
        stack.push(current.errors[i]);
      }
      continue;
    }
    if (!(current instanceof Error)) continue;
    if (isPostgresDeadlockError(current)) return 'deadlock';
    if (isPostgresLockTimeoutError(current)) return 'lock timeout';
    if (isPostgresConnectionLimitError(current)) return 'connection limit';
  }
  return undefined;
}

export function transientMigrateRetryReason(error: unknown): string {
  return findFirstRetryReason(error) ?? 'connection error';
}
