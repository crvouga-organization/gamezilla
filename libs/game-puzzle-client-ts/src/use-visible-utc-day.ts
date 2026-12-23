import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  createTimedValue,
  useOptionalVisibilityPort,
} from '@pkgs/clock-client-ts/solid';
import { UTC_DAY_MS } from '@pkgs/turn-game-shared-ts/daily-puzzles';
import { createMemo, createSignal, onCleanup } from 'solid-js';

const MINUTE_MS = 60_000;
const MINUTES_PER_DAY = UTC_DAY_MS / MINUTE_MS;
assert.positiveInteger(
  MINUTES_PER_DAY,
  'minutes per day must be a positive integer'
);

function useVisibleUtcStep(stepMs: number) {
  const visibility = useOptionalVisibilityPort();
  const [visible, setVisible] = createSignal(visibility?.isVisible() ?? true, {
    equals: false,
  });
  if (visibility) {
    onCleanup(visibility.subscribe(() => setVisible(visibility.isVisible())));
  }
  return createTimedValue(
    (now) => {
      assert.positive(stepMs, 'UTC step interval must be positive');
      return visible() ? Math.floor(now / stepMs) : null;
    },
    (step) => (step === null ? null : (step + 1) * stepMs)
  );
}

export function useVisibleUtcDay() {
  return useVisibleUtcStep(UTC_DAY_MS);
}

export function useDailyCountdown() {
  const minute = useVisibleUtcStep(MINUTE_MS);
  const day = createMemo(() => {
    const current = minute();
    return current === null ? null : Math.floor(current / MINUTES_PER_DAY);
  });
  const minutesLeft = () => {
    const current = minute();
    return current === null
      ? null
      : MINUTES_PER_DAY - (current % MINUTES_PER_DAY);
  };
  return { day, minutesLeft };
}
