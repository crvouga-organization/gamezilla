import type { GitHubApi } from '../adapters/github/api';
import { fetchApi, type Send } from '../adapters/github/api-fetch';
import { ghApi } from '../adapters/github/api-gh';
import { github } from '../adapters/github/index';
import { localProvider, type Store } from '../adapters/memory/local';
import type { ConsoleIdentity, ConsolePorts } from '../app/console';
import type { ControlPorts } from '../app/control';
import type { MergeQueuePorts } from '../app/merge-queue';
import type { SchedulerPorts } from '../app/scheduler';
import type { WorkPorts } from '../app/work';
import { allowed, inReach, validate } from '../domain/edit-policy';
import type { Clock, Report, Spawn } from '../ports/host';
import type { Provider } from '../ports/provider';
import type { Source, Worker } from '../ports/work';
import {
  type Group,
  type ProviderName,
  parseSelection,
  type Selection,
} from './selection';

type Environment = Readonly<Record<string, string | undefined>>;
export type HostCapabilities = {
  readonly env: Environment;
  readonly spawn: Spawn;
  readonly send: Send;
  readonly clock: Clock;
  readonly state: (path: string) => Store;
};
export type Wiring = ConsolePorts &
  ControlPorts &
  MergeQueuePorts &
  SchedulerPorts &
  Pick<WorkPorts, 'queue' | 'branches' | 'reviews'> & {
    readonly identity: ConsoleIdentity;
    readonly selection: Selection;
  };

const DEFAULT_STATE = '.cache/factory/local-state.json';

function required(env: Environment, ...names: readonly string[]): string {
  for (const name of names) {
    const value = env[name];
    if (value) return value;
  }
  throw new Error(`Missing ${names.join(' or ')}`);
}

function githubApi(host: HostCapabilities): GitHubApi {
  const transport = host.env['FACTORY_GITHUB_TRANSPORT'] ?? 'gh';
  if (transport === 'gh') return ghApi(host.spawn);
  if (transport === 'fetch')
    return fetchApi(required(host.env, 'GH_TOKEN'), host.send);
  throw new Error('FACTORY_GITHUB_TRANSPORT takes gh or fetch');
}

function providers(host: HostCapabilities) {
  const built = new Map<ProviderName, Provider>();
  const build = (name: ProviderName): Provider => {
    if (name === 'local')
      return localProvider(
        host.state(host.env['FACTORY_STATE'] ?? DEFAULT_STATE),
        () => new Date(host.clock.now()).toISOString()
      );
    return github(githubApi(host), {
      repository: required(host.env, 'FACTORY_REPOSITORY', 'GITHUB_REPOSITORY'),
      runId: host.env['GITHUB_RUN_ID'],
      allow: allowed,
    });
  };
  return (name: ProviderName): Provider => {
    const known = built.get(name) ?? build(name);
    built.set(name, known);
    return known;
  };
}

export function wire(host: HostCapabilities): Wiring {
  const selection = parseSelection(host.env['FACTORY_PROVIDERS']);
  const provider = providers(host);
  const of = (group: Group) => provider(selection[group]);
  const pause = of('pause').pause();
  const code = of('host').host(() => pause.active());
  const settings = of('settings');
  return {
    selection,
    identity: {
      name:
        host.env['FACTORY_REPOSITORY'] ??
        host.env['GITHUB_REPOSITORY'] ??
        'local',
      providers: selection,
      links: { ...settings.links, ...of('host').links },
    },
    ...of('tracker').tracker(),
    pause,
    ...code,
    pipelines: of('pipelines').pipelines(),
    settings: settings.settings(),
    clock: host.clock,
  };
}

export function workPorts(
  wiring: Wiring,
  source: Pick<Source, 'revision'>,
  worker: Worker,
  report: Report
): WorkPorts {
  return {
    queue: wiring.queue,
    pause: wiring.pause,
    source,
    branches: wiring.branches,
    reviews: wiring.reviews,
    select: (items) => items.find((item) => inReach(item, allowed)),
    validate: (changes) => validate(changes, allowed),
    worker,
    report,
  };
}
