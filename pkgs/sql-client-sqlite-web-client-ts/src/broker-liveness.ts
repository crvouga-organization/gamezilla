// @io-wall-ok platform random
import { liveSqlDbHostSuccessor } from '@pkgs/sql-client-sqlite-web-shared-ts/sql-db-host-protocol';

export type LivenessLocks = Pick<LockManager, 'request'> &
  Partial<Pick<LockManager, 'query'>>;

export type HeldLock = { readonly name: string; readonly release: () => void };

export async function holdLivenessLock(
  locks: LivenessLocks | undefined,
  prefix: string
): Promise<HeldLock | null> {
  if (locks === undefined) return null;
  const name = `${prefix}:${crypto.randomUUID()}`;
  return new Promise((resolve) => {
    void locks.request(
      name,
      { mode: 'exclusive' },
      () => new Promise<void>((release) => resolve({ name, release }))
    );
  });
}

export async function liveBrokerSuccessor(
  locks: LivenessLocks | undefined,
  protocolVersion: number
): Promise<number> {
  const { held } = (await locks?.query?.()) ?? {};
  return liveSqlDbHostSuccessor(
    protocolVersion,
    (held ?? []).flatMap(({ name }) => name ?? [])
  );
}

export function defaultLocks(): LivenessLocks | undefined {
  return globalThis.navigator?.locks;
}
