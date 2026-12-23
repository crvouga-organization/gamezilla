// @io-wall-ok coordination
import type { TabLocks } from '@pkgs/browser-root-shared-ts/tab-locks';

export function webTabLocks(): TabLocks | null {
  const locks: LockManager | undefined = globalThis.navigator?.locks;
  if (locks === undefined) return null;
  return {
    hold: (name, options, work) =>
      locks.request(name, options, (lock) => work(lock !== null)),
    held: async () => {
      const { held } = await locks.query();
      return (held ?? []).flatMap(({ name }) => name ?? []);
    },
  };
}
