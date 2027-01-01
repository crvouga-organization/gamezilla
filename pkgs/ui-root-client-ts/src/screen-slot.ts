import {
  afterPaint,
  type FramePort,
  useOptionalFramePort,
  useOptionalTimers,
} from '@pkgs/clock-client-ts/solid';
import type { Timers } from '@pkgs/clock-shared-ts/types';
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

type QueueEntry = {
  readonly start: () => void;
  cancelled: boolean;
};

type Queue = (start: () => void) => () => void;

const queues = new WeakMap<FramePort, Queue>();

function createQueue(frame: FramePort, timers: Timers): Queue {
  const pending: QueueEntry[] = [];
  let stopActive: (() => void) | undefined;

  const dropCancelledHead = (): void => {
    while (pending.length > 0 && pending[0]?.cancelled) pending.shift();
  };

  const schedule = (): void => {
    if (stopActive !== undefined) return;
    dropCancelledHead();
    if (pending.length === 0) return;
    stopActive = afterPaint(frame, timers, () => {
      stopActive = undefined;
      dropCancelledHead();
      const next = pending.shift();
      next?.start();
      schedule();
    });
  };

  return (start) => {
    const entry: QueueEntry = { start, cancelled: false };
    pending.push(entry);
    schedule();
    return () => {
      entry.cancelled = true;
      if (pending.every((item) => item.cancelled)) {
        pending.length = 0;
        stopActive?.();
        stopActive = undefined;
      }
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
