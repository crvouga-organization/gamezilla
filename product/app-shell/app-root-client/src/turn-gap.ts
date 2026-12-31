// @io-wall-ok timers

import {
  beginPostPaintFrame,
  tryClaimPostPaintTurn,
} from '@platform/clock-client/post-paint-turn';
import { whenForegroundIdle } from '@platform/clock-shared/foreground-work';
import type { Timers } from '@platform/clock-shared/types';

type FrameRequester = {
  readonly request: (callback: (timestampMs: number) => void) => number;
  readonly beforePostPaint?: (() => void) | undefined;
};

const PAINT_FALLBACK_MS = 50;
const POST_PAINT_RETRY_LIMIT = 120;

function delayTurn(timers: Timers): Promise<void> {
  return new Promise((resolve) => {
    timers.setTimeout(() => resolve(), 0);
  });
}

function paintOnce(
  timers: Timers,
  frame: FrameRequester,
  onFrame: () => void
): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    let fallback: unknown;
    const finish = (painted: boolean): void => {
      if (done) return;
      done = true;
      timers.clearTimeout(fallback);
      resolve(painted);
    };
    fallback = timers.setTimeout(() => finish(false), PAINT_FALLBACK_MS);
    frame.request(() => {
      onFrame();
      finish(true);
    });
  });
}

export async function behindNextPaint(
  timers: Timers,
  frame: FrameRequester
): Promise<void> {
  await paintOnce(timers, frame, () => undefined);
  await delayTurn(timers);
}

type PaintTurnState = {
  tail: Promise<void>;
  queued: number;
  busy: boolean;
};

const paintTurns = new WeakMap<Timers, PaintTurnState>();

function paintTurnState(timers: Timers): PaintTurnState {
  const existing = paintTurns.get(timers);
  if (existing !== undefined) return existing;
  const created: PaintTurnState = {
    tail: Promise.resolve(),
    queued: 0,
    busy: false,
  };
  paintTurns.set(timers, created);
  return created;
}

async function waitForPaint(
  timers: Timers,
  frame: FrameRequester
): Promise<void> {
  for (let attempt = 0; attempt < POST_PAINT_RETRY_LIMIT; attempt += 1) {
    const painted = await paintOnce(timers, frame, () =>
      beginPostPaintFrame(frame, timers)
    );
    await delayTurn(timers);
    if (!painted) return;
    if (!tryClaimPostPaintTurn(frame, timers)) continue;
    frame.beforePostPaint?.();
    return;
  }
  frame.beforePostPaint?.();
}

function startPaintTurn(
  state: PaintTurnState,
  timers: Timers,
  frame: FrameRequester
): Promise<void> {
  state.busy = true;
  return waitForPaint(timers, frame).finally(() => {
    state.queued -= 1;
    if (state.queued === 0) state.busy = false;
  });
}

export function afterNextPaint(
  timers: Timers,
  frame: FrameRequester
): Promise<void> {
  const state = paintTurnState(timers);
  state.queued += 1;
  const next = state.busy
    ? state.tail.then(() => startPaintTurn(state, timers, frame))
    : startPaintTurn(state, timers, frame);
  state.tail = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export function createSerializedPaintYield(
  timers: Timers,
  frame: FrameRequester
): () => Promise<void> {
  let queue: Promise<void> = Promise.resolve();
  return () => {
    const next = queue.then(() => afterNextPaint(timers, frame));
    queue = next.catch(() => undefined);
    return next;
  };
}

export function yieldMacrotask(): Promise<void> {
  const scheduler = globalThis.scheduler;
  if (
    typeof scheduler !== 'undefined' &&
    typeof scheduler.yield === 'function'
  ) {
    return scheduler.yield();
  }
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export async function stageFullRuntime<Env, Client>(args: {
  readonly yieldTurn?: () => Promise<void>;
  readonly createEnv: () => Env;
  readonly createClient: (env: Env) => Client;
}): Promise<{ readonly env: Env; readonly client: Client }> {
  const yieldTurn = args.yieldTurn ?? yieldMacrotask;
  await yieldTurn();
  const env = args.createEnv();
  await yieldTurn();
  const client = args.createClient(env);
  await yieldTurn();
  return { env, client };
}

export async function stageTabImports(
  loads: readonly (() => Promise<unknown>)[],
  disposed: () => boolean,
  yieldTurn = yieldMacrotask
): Promise<void> {
  for (const load of loads) {
    await yieldTurn();
    if (disposed()) return;
    await Promise.resolve()
      .then(load)
      .catch(() => undefined);
  }
}

export async function yieldForPrewarm(
  signal: AbortSignal,
  timers?: Timers
): Promise<void> {
  await (timers === undefined ? yieldMacrotask() : delayTurn(timers));
  if (signal.aborted) return;
  return new Promise<void>((resolve) => {
    function cancel() {
      stop();
      resolve();
    }
    signal.addEventListener('abort', cancel, { once: true });
    const stop = whenForegroundIdle(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    });
  });
}
