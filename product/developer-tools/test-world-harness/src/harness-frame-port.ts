import {
  createHarnessFrames,
  type HarnessFrames,
} from '@platform/clock-shared/harness-frames';
import type { HarnessPage } from '@platform/clock-shared/simulated-page';
import type { Timers } from '@platform/clock-shared/types';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { ClientEnv } from '@product/app-env-client/client-env';

type Scheduler = Session['scheduler']['underlying'];

type Display = {
  readonly awaited: ReadonlySet<number>;
  readonly page: Pick<HarnessPage, 'state'>;
};

type Displays = { readonly all: Set<Display>; isHurried: boolean };

const LONGEST_DRAWING_MS = 200;

const MOST_STEPS = 10_000;

const displays = new WeakMap<Scheduler, Displays>();

function displaysOf(scheduler: Scheduler): Displays {
  const known = displays.get(scheduler);
  if (known !== undefined) return known;
  const created: Displays = { all: new Set(), isHurried: false };
  displays.set(scheduler, created);
  return created;
}

function noting(awaited: Set<number>, frames: HarnessFrames): HarnessFrames {
  let isDrawing = false;
  return {
    request: (callback) => {
      const handle = frames.request((at) => {
        awaited.delete(handle);
        isDrawing = true;
        try {
          callback(at);
        } finally {
          isDrawing = false;
        }
      });
      if (!isDrawing) awaited.add(handle);
      return handle;
    },
    cancel: (handle) => {
      awaited.delete(handle);
      frames.cancel(handle);
    },
  };
}

export function harnessFramePort(
  scheduler: Scheduler,
  page: Pick<HarnessPage, 'frames' | 'state'>
): ClientEnv['frame'] {
  const { clock } = scheduler;
  const awaited = new Set<number>();
  displaysOf(scheduler).all.add({ awaited, page });
  const beforePostPaint = new Set<() => void>();
  return {
    ...noting(awaited, page.frames),
    monotonicNow: () => clock.now(),
    synchronizedWithPaint: true,
    beforePostPaint: () => {
      for (const run of beforePostPaint) run();
    },
    onBeforePostPaint: (run) => {
      beforePostPaint.add(run);
      return () => {
        beforePostPaint.delete(run);
      };
    },
  };
}

type WindowFrames = Pick<
  Window,
  'cancelAnimationFrame' | 'requestAnimationFrame'
>;

const windows = new WeakMap<WindowFrames, WindowFrames[]>();

function drawThrough(view: WindowFrames, frames: WindowFrames): () => void {
  const { requestAnimationFrame, cancelAnimationFrame } = view;
  const layers = windows.get(view) ?? [
    { requestAnimationFrame, cancelAnimationFrame },
  ];
  windows.set(view, layers);
  layers.push(frames);
  Object.assign(view, frames);
  return () => {
    layers.splice(layers.indexOf(frames), 1);
    Object.assign(view, layers.at(-1));
  };
}

export function showWindow(
  view: WindowFrames,
  scheduler: Scheduler,
  timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>
): () => void {
  const awaited = new Set<number>();
  const { request, cancel } = noting(
    awaited,
    createHarnessFrames({ clock: scheduler.clock, timers })
  );
  displaysOf(scheduler).all.add({ awaited, page: { state: () => 'shown' } });
  return drawThrough(view, {
    requestAnimationFrame: request,
    cancelAnimationFrame: cancel,
  });
}

function owesAPicture({ awaited, page }: Display): boolean {
  return awaited.size > 0 && page.state() === 'shown';
}

export async function letPagesDraw(
  scheduler: Scheduler,
  runFor: (durationMs: number) => Promise<void>
): Promise<void> {
  const { all, isHurried } = displaysOf(scheduler);
  if (isHurried) return;
  const latest = scheduler.clock.now() + LONGEST_DRAWING_MS;
  for (let step = 0; step < MOST_STEPS; step++) {
    if (![...all].some(owesAPicture)) return;
    const next = scheduler.nextDueAt();
    if (next === null || next > latest) return;
    await runFor(Math.max(0, next - scheduler.clock.now()));
  }
}

export async function inAHurry<T>(
  scheduler: Scheduler,
  work: () => Promise<T>
): Promise<T> {
  const room = displaysOf(scheduler);
  const wasHurried = room.isHurried;
  room.isHurried = true;
  try {
    return await work();
  } finally {
    room.isHurried = wasHurried;
  }
}
