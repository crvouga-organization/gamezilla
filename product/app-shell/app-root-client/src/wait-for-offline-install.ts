import type { Timers } from '@platform/clock-shared/types';
import type { StartupProgress } from './startup-stall';

const IDLE_MS = 2_000;
const MAX_WAIT_MS = 20_000;

export function waitForOfflineInstall(args: {
  readonly timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly progress: StartupProgress;
  readonly start: () => void;
}): () => void {
  const { timers } = args;
  let idle: unknown;
  let waiting = true;
  function finish() {
    if (!waiting) return;
    cancel();
    args.start();
  }
  function restart() {
    if (!waiting) return;
    timers.clearTimeout(idle);
    idle = timers.setTimeout(finish, IDLE_MS);
  }
  function cancel() {
    if (!waiting) return;
    waiting = false;
    stop();
    timers.clearTimeout(idle);
    timers.clearTimeout(deadline);
  }
  const deadline = timers.setTimeout(finish, MAX_WAIT_MS);
  const stop = args.progress.observe(restart);
  restart();
  return cancel;
}
