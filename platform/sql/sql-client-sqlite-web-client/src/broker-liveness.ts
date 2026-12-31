// @io-wall-ok random
import { webTabLocks } from '@platform/browser-client/web-tab-locks';
import type { TabLocks } from '@platform/browser-shared/tab-locks';
import { liveSqlDbHostSuccessor } from '@platform/sql-client-sqlite-web-shared/sql-db-host-protocol';

export type HeldLock = { readonly name: string; readonly release: () => void };

export async function holdLivenessLock(
  locks: TabLocks | null,
  prefix: string
): Promise<HeldLock | null> {
  if (locks === null) return null;
  const name = `${prefix}:${crypto.randomUUID()}`;
  return new Promise((resolve) => {
    locks
      .hold(
        name,
        {},
        () => new Promise<void>((release) => resolve({ name, release }))
      )
      .catch(() => resolve(null));
  });
}

export async function liveBrokerSuccessor(
  locks: TabLocks | null,
  protocolVersion: number
): Promise<number> {
  return liveSqlDbHostSuccessor(protocolVersion, (await locks?.held()) ?? []);
}

export function defaultLocks(): TabLocks | null {
  return webTabLocks();
}
