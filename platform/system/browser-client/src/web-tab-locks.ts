// @io-wall-ok coordination
import type { TabLocks } from '@platform/browser-shared/tab-locks';
import { maybeMissing } from './maybe-missing';

export function webTabLocks(): TabLocks | null {
  if (typeof navigator === 'undefined') return null;
  const locks = maybeMissing(navigator.locks);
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
