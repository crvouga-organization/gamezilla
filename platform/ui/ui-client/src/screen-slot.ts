import {
  afterPaint,
  type FramePort,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { Timers } from '@platform/clock-shared/types';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  children,
  createMemo,
  createSignal,
  flush,
  untrack,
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

type Queue = (start: () => void) => () => void;

function useVisibleTurn(schedule: Queue): Accessor<boolean> {
  const active = useScreenActive();
  const [ready, setReady] = createSignal(false);
  createSteadyEffect(
    () => !ready() && active(),
    (waiting) => (waiting ? schedule(() => setReady(true)) : undefined)
  );
  return ready;
}

const PAINTS_BEFORE = {
  immediate: 0,
  'after-controls': 1,
  'after-board': 3,
} as const;

function afterPaints(
  frame: FramePort,
  timers: Timers,
  paints: number,
  start: () => void
): () => void {
  let cancel = (): void => undefined;
  let turn = start;
  for (let paint = 0; paint < paints; paint += 1) {
    const next = turn;
    turn = () => {
      cancel = afterPaint(frame, timers, next);
    };
  }
  turn();
  return () => cancel();
}

function useInitialPaintPorts() {
  return untrack(() => ({
    frame: useOptionalFramePort(),
    timers: useOptionalTimers(),
  }));
}

export function useStageReady(
  priority: keyof typeof PAINTS_BEFORE
): Accessor<boolean> {
  const { frame, timers } = useInitialPaintPorts();
  const paints = PAINTS_BEFORE[priority];
  if (paints === 0 || !frame?.synchronizedWithPaint || !timers)
    return () => true;
  return useVisibleTurn((start) => afterPaints(frame, timers, paints, start));
}

const DRAWING_SPACING_MS = 40;

const queues = new WeakMap<FramePort, WeakMap<Timers, Queue>>();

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
  let fromPaint = false;
  const pace = createPacedAlarm(timers, () => {
    const painted = fromPaint;
    fromPaint = false;
    const next = pending.shift();
    try {
      if (painted) frame.beforePostPaint?.();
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
      if (pending.length > 0) {
        fromPaint = true;
        pace.after(0);
      }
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
  const { frame, timers } = useInitialPaintPorts();
  if (!frame?.synchronizedWithPaint || !timers) return () => true;
  const byTimer = queues.get(frame) ?? new WeakMap<Timers, Queue>();
  queues.set(frame, byTimer);
  const queue = byTimer.get(timers) ?? createQueue(frame, timers);
  byTimer.set(timers, queue);
  return useVisibleTurn(queue);
}
