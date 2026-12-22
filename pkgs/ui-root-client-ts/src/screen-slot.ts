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

const MAX_DRAWING_BATCH = 10_000;

type Queue = (start: () => void) => () => void;

const queues = new WeakMap<FramePort, Queue>();

function waitForNextPaint(
  frame: FramePort,
  timers: Timers,
  setStop: (stop: (() => void) | null) => void
): Promise<boolean> {
  return new Promise((resolve) => {
    const cancel = afterPaint(frame, timers, () => {
      setStop(null);
      resolve(true);
    });
    setStop(() => {
      cancel();
      setStop(null);
      resolve(false);
    });
  });
}

function createQueue(frame: FramePort, timers: Timers): Queue {
  const pending: (() => void)[] = [];
  let running = false;
  let stopWait: (() => void) | null = null;
  const drain = async (): Promise<void> => {
    running = true;
    try {
      for (
        let count = 0;
        count < MAX_DRAWING_BATCH && pending.length > 0;
        count++
      ) {
        const proceeded = await waitForNextPaint(frame, timers, (stop) => {
          stopWait = stop;
        });
        if (!proceeded) return;
        pending.shift()?.();
      }
    } finally {
      running = false;
    }
  };
  return (start) => {
    pending.push(start);
    if (!running) void drain();
    return () => {
      const index = pending.indexOf(start);
      if (index !== -1) pending.splice(index, 1);
      if (pending.length === 0) stopWait?.();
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
