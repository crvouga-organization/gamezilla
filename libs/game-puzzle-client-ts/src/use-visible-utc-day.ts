import {
  createTimedValue,
  useOptionalVisibilityPort,
} from '@pkgs/clock-client-ts/solid';
import { createSignal, onCleanup } from 'solid-js';
import { DAY_MS } from './content-daily-puzzle';

export function useVisibleUtcDay() {
  const visibility = useOptionalVisibilityPort();
  const [visible, setVisible] = createSignal(visibility?.isVisible() ?? true, {
    equals: false,
  });
  if (visibility) {
    onCleanup(visibility.subscribe(() => setVisible(visibility.isVisible())));
  }
  return createTimedValue(
    (now) => (visible() ? Math.floor(now / DAY_MS) : null),
    (day) => (day === null ? null : (day + 1) * DAY_MS)
  );
}
