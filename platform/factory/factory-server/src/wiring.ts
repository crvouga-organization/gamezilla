import type {
  ConsoleIdentity,
  ConsolePorts,
} from '@platform/factory-shared/console';
import type { ControlPorts } from '@platform/factory-shared/control';
import {
  type Allow,
  inReach,
  validate,
} from '@platform/factory-shared/edit-policy';
import type { Clock, Report } from '@platform/factory-shared/host-ports';
import type { MergeQueuePorts } from '@platform/factory-shared/merge-queue-run';
import type { Provider } from '@platform/factory-shared/provider';
import type { Schedule } from '@platform/factory-shared/schedule';
import type { SchedulerPorts } from '@platform/factory-shared/scheduler';
import type { QueueWorker, Source } from '@platform/factory-shared/work-ports';
import type { WorkPorts } from '@platform/factory-shared/work-run';
import type { Group, Selection } from './provider-selection';

export type WiringOptions = {
  readonly name: string;
  readonly selection: Selection;
  readonly provider: (name: string) => Provider;
  readonly clock: Clock;
  readonly schedule: Schedule;
};
export type Wiring = ConsolePorts &
  ControlPorts &
  MergeQueuePorts &
  SchedulerPorts &
  Pick<WorkPorts, 'queue' | 'branches' | 'reviews'> & {
    readonly identity: ConsoleIdentity;
    readonly selection: Selection;
  };
export type WorkParts = {
  readonly source: Pick<Source, 'revision'>;
  readonly worker: QueueWorker;
  readonly started: WorkPorts['started'];
  readonly report: Report;
  readonly allow: Allow;
};

export function wire(options: WiringOptions): Wiring {
  const { selection, clock, schedule } = options;
  const built = new Map<string, Provider>();
  const of = (group: Group): Provider => {
    const name = selection[group];
    const known = built.get(name) ?? options.provider(name);
    built.set(name, known);
    return known;
  };
  const pause = of('pause').pause();
  const settings = of('settings');
  return {
    selection,
    identity: {
      name: options.name,
      providers: selection,
      links: { ...settings.links, ...of('host').links },
    },
    ...of('tracker').tracker(),
    pause,
    ...of('host').host(() => pause.active()),
    pipelines: of('pipelines').pipelines(),
    settings: settings.settings(),
    clock,
    schedule,
  };
}

export function workPorts(wiring: Wiring, parts: WorkParts): WorkPorts {
  const { allow } = parts;
  return {
    queue: wiring.queue,
    pause: wiring.pause,
    source: parts.source,
    branches: wiring.branches,
    reviews: wiring.reviews,
    select: (items) => items.find((item) => inReach(item, allow)),
    validate: (changes) => validate(changes, allow),
    worker: parts.worker,
    started: parts.started,
    report: parts.report,
  };
}
