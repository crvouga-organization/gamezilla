import {
  afterPaint,
  type FramePort,
  useOptionalClockContext,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { Clock, Timers } from '@platform/clock-shared/types';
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
import { useArrivalHold } from './steady-arrival/arrival-scope';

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
  const ready = useVisibleTurn((start) =>
    afterPaints(frame, timers, paints, start)
  );
  const active = useScreenActive();
  useArrivalHold(() => !ready() && active());
  return ready;
}

/** The rest a page gets after a drawing heavy enough to be felt. */
const DRAWING_SPACING_MS = 40;
const NEXT_FRAME_MS = 16;
/** Past this, what is drawn is shown, and the rest wait as a batch of their own. */
const BATCH_WAIT_MS = 600;

/** Twice what the drawing took, so quick boards follow frame by frame. */
function restAfter(drawingMs: number): number {
  return Math.min(DRAWING_SPACING_MS, Math.max(NEXT_FRAME_MS, drawingMs * 2));
}

/** Drawings asked for together, to be shown together. */
type Batch = {
  readonly settled: Accessor<boolean>;
  readonly join: () => void;
  readonly leave: () => void;
};

type Drawing = {
  batch: Batch;
  readonly start: (settled: Accessor<boolean>) => void;
};

type DrawingQueue = (start: Drawing['start']) => () => void;

function createBatch(): Batch {
  const [waiting, setWaiting] = createSignal(0);
  return {
    settled: () => waiting() === 0,
    join: () => setWaiting((count) => count + 1),
    leave: () => setWaiting((count) => count - 1),
  };
}

const queues = new WeakMap<FramePort, WeakMap<Timers, DrawingQueue>>();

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

function createQueue(
  frame: FramePort,
  timers: Timers,
  clock: Clock
): DrawingQueue {
  const pending: Drawing[] = [];
  let open: Batch | null = null;
  let begun: { readonly batch: Batch; readonly at: number } | null = null;
  let frameRequest: number | null = null;
  let fromPaint = false;
  const splitOff = (batch: Batch): void => {
    const rest = createBatch();
    for (const drawing of pending) {
      if (drawing.batch !== batch) continue;
      drawing.batch = rest;
      rest.join();
      batch.leave();
    }
  };
  const drawNext = (): void => {
    const next = pending.shift();
    if (next === undefined) return;
    const { batch } = next;
    if (open === batch) open = null;
    if (begun?.batch !== batch) begun = { batch, at: clock.now() };
    try {
      next.start(batch.settled);
      flush();
    } finally {
      batch.leave();
    }
    if (clock.now() - begun.at >= BATCH_WAIT_MS) splitOff(batch);
  };
  const pace = createPacedAlarm(timers, () => {
    const painted = fromPaint;
    fromPaint = false;
    const startedAt = clock.now();
    try {
      if (painted) frame.beforePostPaint?.();
      drawNext();
      flush();
    } finally {
      if (pending.length > 0 && !pace.active()) {
        pace.after(restAfter(clock.now() - startedAt));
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
    open ??= createBatch();
    const drawing: Drawing = { batch: open, start };
    drawing.batch.join();
    pending.push(drawing);
    startIfIdle();
    return () => {
      const index = pending.indexOf(drawing);
      if (index !== -1) {
        pending.splice(index, 1);
        drawing.batch.leave();
      }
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

export type DrawingTurn = {
  /** Build the drawing now: one at a time, so no frame freezes the page. */
  readonly draw: Accessor<boolean>;
  /** Show it: true for every drawing of the batch in the same moment. */
  readonly show: Accessor<boolean>;
};

export function useDrawingTurn(): DrawingTurn {
  const { frame, timers } = useInitialPaintPorts();
  const clock = untrack(() => useOptionalClockContext()?.clock);
  if (!frame?.synchronizedWithPaint || !timers || !clock)
    return { draw: () => true, show: () => true };
  const byTimer = queues.get(frame) ?? new WeakMap<Timers, DrawingQueue>();
  queues.set(frame, byTimer);
  const queue = byTimer.get(timers) ?? createQueue(frame, timers, clock);
  byTimer.set(timers, queue);
  const [batch, setBatch] = createSignal<Pick<Batch, 'settled'>>();
  const draw = useVisibleTurn((ready) =>
    queue((settled) => {
      setBatch({ settled });
      ready();
    })
  );
  return { draw, show: () => draw() && batch()?.settled() === true };
}
