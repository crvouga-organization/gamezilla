// @io-wall-ok timers

import { whenForegroundIdle } from '@platform/clock-shared/foreground-work';
import type { Timers } from '@platform/clock-shared/types';

type FrameRequester = {
  readonly request: (callback: (timestampMs: number) => void) => number;
  readonly beforePostPaint?: (() => void) | undefined;
};

const PAINT_FALLBACK_MS = 50;

export function afterNextPaint(
  timers: Timers,
  frame: FrameRequester
): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    let fallback: unknown;
    const finish = (painted: boolean): void => {
      if (done) return;
      done = true;
      timers.clearTimeout(fallback);
      timers.setTimeout(() => {
        if (painted) frame.beforePostPaint?.();
        resolve();
      }, 0);
    };
    fallback = timers.setTimeout(() => finish(false), PAINT_FALLBACK_MS);
    frame.request(() => finish(true));
  });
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

export async function yieldForPrewarm(signal: AbortSignal): Promise<void> {
  await yieldMacrotask();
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
