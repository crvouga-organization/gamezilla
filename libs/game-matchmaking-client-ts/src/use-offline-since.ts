import {
  useClock,
  useOptionalVisibilityPort,
} from '@pkgs/clock-client-ts/solid';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { type Accessor, createMemo, createSignal, onCleanup } from 'solid-js';

export function useClockResume(): Accessor<number> {
  const visibility = useOptionalVisibilityPort();
  const [resume, setResume] = createSignal(0);
  if (visibility)
    onCleanup(
      visibility.subscribe(() => {
        if (visibility.isVisible()) setResume((count) => count + 1);
      })
    );
  return resume;
}

export function useOfflineSince(): Accessor<number | null> {
  const sync = useSyncEngine();
  const clock = useClock();
  const resume = useClockResume();
  const disconnectedAt = createMemo<number | null>((since) =>
    sync.status().online ? null : (since ?? clock.now())
  );
  return () => {
    resume();
    return disconnectedAt();
  };
}
