import {
  useOptionalFramePort,
  useOptionalTimers,
} from '@pkgs/clock-client-ts/solid';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  children,
  createMemo,
  createSignal,
  onCleanup,
} from 'solid-js';

export function createScreenSlot(read: Accessor<JSX.Element>) {
  const content = children(read);
  const present = createMemo(() =>
    content
      .toArray()
      .some(
        (node) =>
          node !== null &&
          node !== undefined &&
          typeof node !== 'boolean' &&
          node !== ''
      )
  );
  return { content, present };
}

export function useStageReady(priority: 'immediate' | 'after-controls') {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  if (priority === 'immediate' || !frame?.synchronizedWithPaint || !timers)
    return () => true;
  const [ready, setReady] = createSignal(false);
  let stop = () => frame.cancel(request);
  const request = frame.request(() => {
    const timer = timers.setTimeout(() => setReady(true), 0);
    stop = () => timers.clearTimeout(timer);
  });
  onCleanup(() => stop());
  return ready;
}
