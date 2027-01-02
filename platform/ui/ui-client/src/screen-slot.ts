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

const DRAWING_SPACING_MS = 40;
const NEXT_FRAME_MS = 16;
const BATCH_WAIT_MS = 600;

function restAfter(drawingMs: number): number {
  return Math.min(DRAWING_SPACING_MS, Math.max(NEXT_FRAME_MS, drawingMs * 2));
}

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

class PacedDrawings {
  private readonly pending: Drawing[] = [];
  private open: Batch | null = null;
  private begun: { readonly batch: Batch; readonly at: number } | null = null;
  private frameRequest: number | null = null;
  private fromPaint = false;
  private readonly pace: ReturnType<typeof createPacedAlarm>;

  constructor(
    private readonly frame: FramePort,
    timers: Timers,
    private readonly clock: Clock
  ) {
    this.pace = createPacedAlarm(timers, () => this.drawPaced());
  }

  enqueue(start: Drawing['start']): () => void {
    this.open ??= createBatch();
    const drawing: Drawing = { batch: this.open, start };
    drawing.batch.join();
    this.pending.push(drawing);
    this.startIfIdle();
    return () => this.withdraw(drawing);
  }

  private withdraw(drawing: Drawing): void {
    const index = this.pending.indexOf(drawing);
    if (index !== -1) {
      this.pending.splice(index, 1);
      drawing.batch.leave();
    }
    if (this.pending.length > 0) return;
    if (this.frameRequest !== null) {
      this.frame.cancel(this.frameRequest);
      this.frameRequest = null;
    }
    this.pace.clear();
  }

  private splitOff(batch: Batch): void {
    const rest = createBatch();
    for (const drawing of this.pending) {
      if (drawing.batch !== batch) continue;
      drawing.batch = rest;
      rest.join();
      batch.leave();
    }
  }

  private drawNext(): void {
    const next = this.pending.shift();
    if (next === undefined) return;
    const { batch } = next;
    if (this.open === batch) this.open = null;
    const begun =
      this.begun?.batch === batch
        ? this.begun
        : { batch, at: this.clock.now() };
    this.begun = begun;
    try {
      next.start(batch.settled);
      flush();
    } finally {
      batch.leave();
    }
    if (this.clock.now() - begun.at >= BATCH_WAIT_MS) this.splitOff(batch);
  }

  private drawPaced(): void {
    const painted = this.fromPaint;
    this.fromPaint = false;
    const startedAt = this.clock.now();
    try {
      if (painted) this.frame.beforePostPaint?.();
      this.drawNext();
      flush();
    } finally {
      if (this.pending.length > 0 && !this.pace.active()) {
        this.pace.after(restAfter(this.clock.now() - startedAt));
      }
    }
  }

  private startIfIdle(): void {
    if (
      this.frameRequest !== null ||
      this.pace.active() ||
      this.pending.length === 0
    )
      return;
    this.frameRequest = this.frame.request(() => {
      this.frameRequest = null;
      if (this.pending.length > 0) {
        this.fromPaint = true;
        this.pace.after(0);
      }
    });
  }
}

function createQueue(
  frame: FramePort,
  timers: Timers,
  clock: Clock
): DrawingQueue {
  const drawings = new PacedDrawings(frame, timers, clock);
  return (start) => drawings.enqueue(start);
}

export type DrawingTurn = {
  readonly draw: Accessor<boolean>;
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
