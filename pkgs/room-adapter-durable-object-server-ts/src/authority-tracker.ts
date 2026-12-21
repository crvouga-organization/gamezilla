import type { DurableObjectInstanceState } from '@pkgs/room-adapter-durable-object-shared-ts/types';

export type AuthorityChangeHook<Env> = (
  env: Env,
  topic: string,
  online: boolean
) => Promise<void> | void;

export type AuthorityTracker = {
  syncAfterUpgrade(
    topic: string,
    hadAuthority: boolean,
    hasAuthority: boolean
  ): Promise<void>;
  markOffline(topic: string): void;
  markOfflineIfLost(
    topic: string,
    hadAuthority: boolean,
    hasAuthority: boolean
  ): void;
  ensureConfirmed(topic: string, hasAuthority: boolean): void;
};

export function createAuthorityTracker<Env>(
  ctx: DurableObjectInstanceState,
  env: Env,
  hook: AuthorityChangeHook<Env> | undefined
): AuthorityTracker {
  const confirmed = new Set<string>();
  const report = (
    topic: string,
    online: boolean,
    wait: boolean
  ): Promise<void> => {
    if (hook === undefined) return Promise.resolve();
    if (online) confirmed.add(topic);
    else confirmed.delete(topic);
    const work = Promise.resolve()
      .then(() => hook(env, topic, online))
      .catch(() => undefined);
    if (wait) return work;
    ctx.waitUntil(work);
    return Promise.resolve();
  };
  return {
    syncAfterUpgrade: (topic, hadAuthority, hasAuthority) => {
      if (hasAuthority && !hadAuthority) return report(topic, true, true);
      if (hasAuthority && !confirmed.has(topic)) {
        void report(topic, true, false);
      }
      return Promise.resolve();
    },
    markOffline: (topic) => {
      void report(topic, false, false);
    },
    markOfflineIfLost: (topic, hadAuthority, hasAuthority) => {
      if (hadAuthority && !hasAuthority) void report(topic, false, false);
    },
    ensureConfirmed: (topic, hasAuthority) => {
      if (hasAuthority && !confirmed.has(topic)) {
        void report(topic, true, false);
      }
    },
  };
}
