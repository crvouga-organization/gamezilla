import { ClockProvider, useClockContext } from '@platform/clock-client/solid';
import type { JSX } from '@solidjs/web';

export function StoryStoppedClock(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const outer = useClockContext();
  return (
    <ClockProvider
      clock={{ now: () => 0 }}
      timers={outer.timers}
      frame={outer.frame}
      visibility={outer.visibility}
    >
      {props.children}
    </ClockProvider>
  );
}
