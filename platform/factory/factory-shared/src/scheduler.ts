import type { Clock } from './host-ports';
import type { Pause, Pipelines } from './operations-ports';
import { retry } from './retry';
import {
  type PeriodicPipeline,
  periodicWake,
  type Schedule,
  shouldTick,
} from './schedule';

const RETRY_DELAYS = [5000, 15_000, 45_000];

export type SchedulerPorts = {
  readonly pipelines: Pipelines;
  readonly pause: Pick<Pause, 'active'>;
  readonly clock: Clock;
  readonly schedule: Schedule;
};
type Steady = <T>(request: () => Promise<T>) => Promise<T>;

async function wake(
  ports: SchedulerPorts,
  steady: Steady,
  job: PeriodicPipeline
): Promise<string> {
  const { pipeline, recovery } = job;
  const runs = await steady(() => ports.pipelines.runs(pipeline));
  const [failed] =
    recovery === undefined
      ? []
      : await steady(() => ports.pipelines.runs(recovery.after));
  const due = periodicWake(job, runs, failed, ports.clock.now());
  if (due === null) return `${pipeline} is on time.`;
  const recovering = due === 'recover' && recovery !== undefined;
  await steady(() =>
    ports.pipelines.start(pipeline, recovering ? recovery.inputs : {})
  );
  return recovering
    ? `Started ${pipeline} to recover ${recovery.after}.`
    : `Started overdue ${pipeline}.`;
}

export async function tick(ports: SchedulerPorts): Promise<readonly string[]> {
  const steady: Steady = (request) =>
    retry(request, ports.clock.sleep, RETRY_DELAYS);
  const { pipeline, periodic } = ports.schedule;
  const self = await steady(() => ports.pipelines.current());
  const runs = await steady(() => ports.pipelines.runs(pipeline));
  if (!shouldTick(self, runs, ports.clock.now()))
    return ['A newer run keeps the schedule.'];
  await steady(() => ports.pipelines.start(pipeline));
  const messages = ['Started the next run.'];
  if (await steady(() => ports.pause.active()))
    return [...messages, 'The factory is paused.'];
  for (const job of periodic) messages.push(await wake(ports, steady, job));
  return messages;
}
