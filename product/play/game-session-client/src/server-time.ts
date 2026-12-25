import { createTimedValue, useClock } from '@pkgs/clock-client-ts/solid';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { type Accessor, createMemo } from 'solid-js';

export function useServerAheadMs(): Accessor<number> {
  const sync = useSyncEngine();
  return createMemo(() => sync.status().serverAheadMs);
}

export function useServerNow(): () => number {
  const clock = useClock();
  const ahead = useServerAheadMs();
  return () => clock.now() + ahead();
}

export function createServerTimedValue<T>(
  compute: (serverNowMs: number) => T,
  changesAt: (value: T, serverNowMs: number) => number | null,
  stampedByServer: Accessor<boolean> = () => true
): Accessor<T> {
  const serverAhead = useServerAheadMs();
  const ahead = () => (stampedByServer() ? serverAhead() : 0);
  return createTimedValue(
    (now) => compute(now + ahead()),
    (value, now) => {
      const at = changesAt(value, now + ahead());
      return at === null ? null : at - ahead();
    }
  );
}
