import {
  createTimedValue,
  useOptionalVisibilityPort,
} from '@pkgs/clock-client-ts/solid';
import { createMemo, createSignal, onCleanup } from 'solid-js';
import { DAY_MS } from './content-daily-puzzle';

function useVisibleUtcStep(stepMs: number) {
  const visibility = useOptionalVisibilityPort();
  const [visible, setVisible] = createSignal(visibility?.isVisible() ?? true, {
    equals: false,
  });
  if (visibility) {
    onCleanup(visibility.subscribe(() => setVisible(visibility.isVisible())));
  }
  return createTimedValue(
    (now) => (visible() ? Math.floor(now / stepMs) : null),
    (step) => (step === null ? null : (step + 1) * stepMs)
  );
}

export function useVisibleUtcDay() {
  return useVisibleUtcStep(DAY_MS);
}

export function useDailyCountdown() {
  const minuteMs = 60_000;
  const perDay = DAY_MS / minuteMs;
  const minute = useVisibleUtcStep(minuteMs);
  const day = createMemo(() => {
    const current = minute();
    return current === null ? null : Math.floor(current / perDay);
  });
  const minutesLeft = () => {
    const current = minute();
    return current === null ? null : perDay - (current % perDay);
  };
  return { day, minutesLeft };
}
