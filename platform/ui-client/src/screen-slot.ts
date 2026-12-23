import {
  type FramePort,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import type { Timers } from '@platform/clock-shared/types';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  children,
  createMemo,
  createSignal,
  flush,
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

const DRAWING_SPACING_MS = 40;

type Queue = (start: () => void) => () => void;

const queues = new WeakMap<FramePort, Queue>();

function createPacedAlarm(timers: Timers, run: () => void) {
  let handle: unknown;
  let scheduled = false;
  const clear = (): void => {
    if (!scheduled) return;
    timers.clearTimeout(handle);
    handle = undefined;
    scheduled = false;
  };
  return {
    active: () => scheduled,
    clear,
    after(ms: number) {
      clear();
      scheduled = true;
      handle = timers.setTimeout(() => {
        handle = undefined;
        scheduled = false;
        run();
      }, ms);
    },
  };
}

function createQueue(frame: FramePort, timers: Timers): Queue {
  const pending: (() => void)[] = [];
  let frameRequest: number | null = null;
  const pace = createPacedAlarm(timers, () => {
    const next = pending.shift();
    try {
      next?.();
      flush();
    } finally {
      if (pending.length > 0 && !pace.active()) {
        pace.after(DRAWING_SPACING_MS);
      }
    }
  });
  const startIfIdle = (): void => {
    if (frameRequest !== null || pace.active() || pending.length === 0) return;
    frameRequest = frame.request(() => {
      frameRequest = null;
      if (pending.length > 0) pace.after(0);
    });
  };
  return (start) => {
    pending.push(start);
    startIfIdle();
    return () => {
      const index = pending.indexOf(start);
      if (index !== -1) pending.splice(index, 1);
      if (pending.length === 0) {
        if (frameRequest !== null) {
          frame.cancel(frameRequest);
          frameRequest = null;
        }
        pace.clear();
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
