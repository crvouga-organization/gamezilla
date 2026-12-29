import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createSignal,
  flush,
  onCleanup,
  type ParentProps,
  Show,
} from 'solid-js';
import { afterPaint, useOptionalFramePort, useOptionalTimers } from './solid';

function usePainted(): Accessor<boolean> {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  if (!frame?.synchronizedWithPaint || timers === undefined) return () => true;
  const [painted, setPainted] = createSignal(false);
  onCleanup(
    afterPaint(frame, timers, () => {
      setPainted(true);
      flush();
    })
  );
  return painted;
}

/**
 * A part of a long screen that is drawn once what stands before it has been
 * painted. Parts that wait together come from top to bottom, as many in a frame
 * as fit, so a long screen never holds up the answer to a press. Until then an
 * unseen mark tells the layout around it that it will come. Nothing that is
 * already drawn may stand below it. `now` draws it at once.
 */
export function InTurn(
  props: ParentProps<{ readonly now?: boolean | undefined }>
): JSX.Element {
  const painted = usePainted();
  return (
    <Show
      when={props.now === true || painted()}
      fallback={<span hidden data-in-turn="" />}
    >
      {props.children}
    </Show>
  );
}
