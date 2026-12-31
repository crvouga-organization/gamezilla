import type { GitHubApi } from '@platform/factory-adapter-github-shared/api';
import {
  fetchApi,
  type Send,
} from '@platform/factory-adapter-github-shared/api-fetch';
import { ghApi } from '@platform/factory-adapter-github-shared/api-gh';
import { github } from '@platform/factory-adapter-github-shared/github';
import {
  localProvider,
  type Store,
} from '@platform/factory-adapter-memory-shared/local-provider';
import type { Clock, Spawn } from '@platform/factory-shared/host-ports';
import type { Provider } from '@platform/factory-shared/provider';
import type { FactoryConfig } from './factory-config';
import { parseSelection } from './provider-selection';
import { type Wiring, wire } from './wiring';

type Environment = Readonly<Record<string, string | undefined>>;
export type HostCapabilities = {
  readonly env: Environment;
  readonly spawn: Spawn;
  readonly send: Send;
  readonly clock: Clock;
  readonly state: (path: string) => Store;
};
type Assembly = Pick<FactoryConfig, 'allow' | 'schedule' | 'github'>;

const PROVIDERS = ['github', 'local'];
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

function provider(host: HostCapabilities, config: Assembly) {
  return (name: string): Provider => {
    if (name === 'local')
      return localProvider(
        host.state(host.env['FACTORY_STATE'] ?? DEFAULT_STATE),
        () => new Date(host.clock.now()).toISOString(),
        config.schedule.pipeline
      );
    return github(githubApi(host), {
      repository: required(host.env, 'FACTORY_REPOSITORY', 'GITHUB_REPOSITORY'),
      runId: host.env['GITHUB_RUN_ID'],
      allow: config.allow,
      config: config.github,
    });
  };
}

export function assemble(host: HostCapabilities, config: Assembly): Wiring {
  return wire({
    name:
      host.env['FACTORY_REPOSITORY'] ??
      host.env['GITHUB_REPOSITORY'] ??
      'local',
    selection: parseSelection(
      host.env['FACTORY_PROVIDERS'],
      PROVIDERS,
      'github'
    ),
    provider: provider(host, config),
    clock: host.clock,
    schedule: config.schedule,
  });
}
