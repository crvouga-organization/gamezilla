import type { Timers } from '@platform/clock-shared/types';
import type { RunResult } from '@platform/sql-client-shared/interface';
import { isLeaderLostError } from '@platform/sql-client-sqlite-web-shared/rpc';

export const OWNER_ATTEMPTS = 8;
const OWNER_PAUSE_MS = 25;

export type AskOwner = <T>(read: () => Promise<T>) => Promise<T>;
export type AwaitNextOwner = (failures: number) => Promise<void>;

export function createOwnerPause(
  timers: Pick<Timers, 'setTimeout'>
): AwaitNextOwner {
  return async (failures) => {
    if (failures === 1) return;
    await new Promise<void>((resolve) => {
      timers.setTimeout(resolve, OWNER_PAUSE_MS * failures);
    });
  };
}

export function createOwnerReader(awaitNextOwner: AwaitNextOwner): AskOwner {
  return async (read) => {
    for (let failures = 1; failures < OWNER_ATTEMPTS; failures += 1) {
      try {
        return await read();
      } catch (error: unknown) {
        if (!isLeaderLostError(error)) throw error;
      }
      await awaitNextOwner(failures);
    }
    return read();
  };
}

function isObjectValue(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isRowList<T extends Record<string, unknown>>(
  value: unknown
): value is T[] {
  return Array.isArray(value) && value.every(isObjectValue);
}

export function parseRows<T extends Record<string, unknown>>(
  value: unknown,
  op: string
): T[] {
  if (!isRowList<T>(value))
    throw new Error(`${op} returned a value that is not a row list`);
  return value;
}

function isRunResult(value: unknown): value is RunResult {
  if (!isObjectValue(value)) return false;
  return (
    typeof value['changes'] === 'number' &&
    typeof value['lastInsertRowid'] === 'number'
  );
}

export function parseRunResult(value: unknown, op: string): RunResult {
  if (!isRunResult(value)) throw new Error(`${op} returned no run result`);
  return value;
}

export function recordOf(value: unknown): Record<string, unknown> {
  return isObjectValue(value) ? value : {};
}
