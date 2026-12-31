import { useTimers } from '@platform/clock-client/solid';
import { type Accessor, createMemo, createSignal, onCleanup } from 'solid-js';

const AFTER_TAP_MS = 50;

export function createSpectatorBarPlace(shows: Accessor<boolean>) {
  const timers = useTimers();
  const showing = createMemo(shows);
  const visit = createMemo(
    (count: number | undefined) => (count ?? 0) + (showing() ? 0 : 1)
  );
  const fromStart = createMemo(
    (held: boolean | undefined) => held !== false && showing()
  );
  const [settledIn, setSettledIn] = createSignal(-1);
  const inBar = () => showing() && (fromStart() || settledIn() === visit());
  let timer: unknown = null;
  onCleanup(() => timers.clearTimeout(timer));
  return {
    inBar,
    floats: () => showing() && !inBar(),
    settle: (): void => {
      if (!showing() || inBar()) return;
      const tapped = visit();
      timers.clearTimeout(timer);
      timer = timers.setTimeout(() => setSettledIn(tapped), AFTER_TAP_MS);
    },
  };
}
