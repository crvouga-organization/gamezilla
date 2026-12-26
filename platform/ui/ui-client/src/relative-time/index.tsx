import { createDisplayTimedValue } from '@platform/clock-client/display-refresh';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  RELATIVE_TIME_TICK_MS,
  relativeTimeParts,
} from '@platform/ui-shared/relative-time-format';
import type { Accessor } from 'solid-js';

export function useRelativeTimeLabel(at: Accessor<string>): Accessor<string> {
  const { t } = useLingui();
  const parts = createDisplayTimedValue(
    (nowMs) => relativeTimeParts(at(), nowMs),
    (part, nowMs) =>
      part.kind === 'raw' ? null : nowMs + RELATIVE_TIME_TICK_MS
  );
  return () => {
    const p = parts();
    switch (p.kind) {
      case 'raw':
        return p.value;
      case 'minutes': {
        const mins = p.value;
        return t`${mins}m ago`;
      }
      case 'hours': {
        const hours = p.value;
        return t`${hours}h ago`;
      }
      case 'days': {
        const days = p.value;
        return t`${days}d ago`;
      }
      default:
        return t`just now`;
    }
  };
}
