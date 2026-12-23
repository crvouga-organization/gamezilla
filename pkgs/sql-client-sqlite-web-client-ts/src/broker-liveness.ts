// @io-wall-ok random
import { webTabLocks } from '@pkgs/browser-client-ts/web-tab-locks';
import type { TabLocks } from '@pkgs/browser-root-shared-ts/tab-locks';
import { liveSqlDbHostSuccessor } from '@pkgs/sql-client-sqlite-web-shared-ts/sql-db-host-protocol';

export type HeldLock = { readonly name: string; readonly release: () => void };

export async function holdLivenessLock(
  locks: TabLocks | null,
  prefix: string
): Promise<HeldLock | null> {
  if (locks === null) return null;
  const name = `${prefix}:${crypto.randomUUID()}`;
  return new Promise((resolve) => {
    void locks.hold(
      name,
      {},
      () => new Promise<void>((release) => resolve({ name, release }))
    );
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
