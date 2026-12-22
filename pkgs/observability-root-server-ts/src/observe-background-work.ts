import { recordStructuredLog } from '@pkgs/observability-root-shared-ts/log';

export async function observeBackgroundWork<T>(
  promise: Promise<T>,
  forceFlush: () => Promise<void>
): Promise<T> {
  try {
    return await promise;
  } catch (reason: unknown) {
    recordStructuredLog({
      severity: 'error',
      message: 'background task failed',
      loggerName: 'background',
      context: {
        error: reason instanceof Error ? reason : new Error(String(reason)),
      },
    });
    throw reason;
  } finally {
    await Promise.allSettled([Promise.resolve().then(forceFlush)]);
  }
}

type WaitUntil = (work: Promise<unknown>) => void;

export function observedWaitUntil(
  waitUntil: WaitUntil,
  flushWith: (waitUntil: WaitUntil) => void
): WaitUntil {
  return (work) =>
    waitUntil(observeBackgroundWork(work, async () => flushWith(waitUntil)));
}
