import {
  type FramePort,
  useOptionalFramePort,
  useOptionalTimers,
} from '@pkgs/clock-client-ts/solid';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import { type Accessor, createSignal, onCleanup } from 'solid-js';

const DRAWING_SPACING_MS = 40;

type Queue = (start: () => void) => () => void;

const queues = new WeakMap<FramePort, Queue>();

function createQueue(frame: FramePort, timers: Timers): Queue {
  let waiting = 0;
  return (start) => {
    const delay = waiting * DRAWING_SPACING_MS;
    let left = false;
    const leave = (): void => {
      if (left) return;
      left = true;
      waiting -= 1;
    };
    waiting += 1;
    let stop = (): void => frame.cancel(request);
    const request = frame.request(() => {
      const handle = timers.setTimeout(() => {
        leave();
        start();
      }, delay);
      stop = () => timers.clearTimeout(handle);
    });
    return () => {
      stop();
      leave();
    };
  };
}

export function useDrawingTurn(): Accessor<boolean> {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  if (!frame?.synchronizedWithPaint || !timers) return () => true;
  const queue = queues.get(frame) ?? createQueue(frame, timers);
  queues.set(frame, queue);
  const [turn, setTurn] = createSignal(false);
  onCleanup(queue(() => setTurn(true)));
  return turn;
}
