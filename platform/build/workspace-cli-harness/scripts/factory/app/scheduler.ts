import { retry } from '../domain/retry';
import { monitorWake, shouldTick } from '../domain/schedule';
import type { Clock } from '../ports/host';
import type { Pause, Pipelines } from '../ports/operations';

const RETRY_DELAYS = [5000, 15_000, 45_000];

export type SchedulerPorts = {
  readonly pipelines: Pipelines;
  readonly pause: Pick<Pause, 'active'>;
  readonly clock: Clock;
};

async function wakeMonitors(
  ports: SchedulerPorts,
  steady: <T>(request: () => Promise<T>) => Promise<T>
): Promise<string> {
  if (await steady(() => ports.pause.active())) return 'The factory is paused.';
  const monitors = await steady(() => ports.pipelines.runs('monitors'));
  const [release] = await steady(() => ports.pipelines.runs('release'));
  const wake = monitorWake(monitors, release, ports.clock.now());
  if (wake === null) return 'Monitors are on time.';
  await steady(() =>
    ports.pipelines.start(
      'monitors',
      wake === 'recover' ? { recover_promotion: 'true' } : {}
    )
  );
  return wake === 'recover'
    ? 'Started promotion recovery.'
    : 'Started overdue monitors.';
}

export async function tick(ports: SchedulerPorts): Promise<readonly string[]> {
  const steady = <T>(request: () => Promise<T>) =>
    retry(request, ports.clock.sleep, RETRY_DELAYS);
  const self = await steady(() => ports.pipelines.current());
  const factoryRuns = await steady(() => ports.pipelines.runs('factory'));
  if (!shouldTick(self, factoryRuns, ports.clock.now()))
    return ['A newer run keeps the schedule.'];
  await steady(() => ports.pipelines.start('factory'));
  return ['Started the next run.', await wakeMonitors(ports, steady)];
}
