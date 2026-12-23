import { waitQuiescence } from '@pkgs/harness-root-shared-ts/idle';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';

export type Clock = Session['ports']['clock'];
export type Timers = Session['ports']['timers'];

type Scheduled = { readonly dispose: () => void };

function isScheduled(handle: unknown): handle is Scheduled {
  return (
    typeof handle === 'object' &&
    handle !== null &&
    'dispose' in handle &&
    typeof handle.dispose === 'function'
  );
}

function cancel(handle: unknown): void {
  if (isScheduled(handle)) handle.dispose();
}

export function restingTimers({ ports, scheduler }: Session): Timers {
  const start = (run: () => void, ms: number): Scheduled =>
    scheduler.schedule(async () => {
      run();
      await waitQuiescence();
    }, ports.clock.now() + Math.max(0, ms));
  return {
    setTimeout: start,
    clearTimeout: cancel,
    setInterval: (run, ms) => ports.timers.setInterval(() => start(run, 0), ms),
    clearInterval: ports.timers.clearInterval,
  };
}
