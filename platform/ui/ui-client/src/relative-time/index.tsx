import { useClock, useTimers } from '@platform/clock-client/solid';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  RELATIVE_TIME_TICK_MS,
  relativeTimeParts,
} from '@platform/ui-shared/relative-time-format';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';

function createLiveNow(restart: Accessor<unknown>): Accessor<number> {
  const clock = useClock();
  const timers = useTimers();
  const [nowMs, setNowMs] = createSignal(clock.now());
  createEffect(restart, () => {
    setNowMs(clock.now());
    const id = timers.setInterval(() => {
      setNowMs(clock.now());
    }, RELATIVE_TIME_TICK_MS);
    return () => {
      timers.clearInterval(id);
    };
  });
  return nowMs;
}

export function useRelativeTimeLabel(at: Accessor<string>): Accessor<string> {
  const { t } = useLingui();
  const nowMs = createLiveNow(at);
  const parts = createMemo(() => relativeTimeParts(at(), nowMs()));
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
