// @io-wall-ok clock network
import { fetchApi } from '@platform/factory-adapter-github-shared/api-fetch';
import { github } from '@platform/factory-adapter-github-shared/github';
import { createConsole } from '@platform/factory-shared/console';
import { createHandler } from './console-http';
import type { FactoryConfig } from './factory-config';
import { parseSelection } from './provider-selection';
import { wire } from './wiring';

export type WorkerEnv = {
  readonly GITHUB_TOKEN?: string;
  readonly CONSOLE_TOKEN?: string;
  readonly FACTORY_REPO?: string;
  readonly ASSETS: { readonly fetch: (request: Request) => Promise<Response> };
};
type WorkerConfig = Pick<FactoryConfig, 'allow' | 'schedule' | 'github'>;
type WorkerHost = {
  readonly send: (url: string, init: RequestInit) => Promise<Response>;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
};

export function workerHandler(
  env: WorkerEnv,
  host: WorkerHost,
  config: WorkerConfig
): (request: Request) => Promise<Response> {
  const repository = env.FACTORY_REPO ?? '';
  const wiring = wire({
    name: repository,
    selection: parseSelection(undefined, ['github'], 'github'),
    provider: () =>
      github(fetchApi(env.GITHUB_TOKEN ?? '', host.send), {
        repository,
        runId: undefined,
        allow: config.allow,
        config: config.github,
      }),
    clock: { now: host.now, sleep: host.sleep },
    schedule: config.schedule,
  });
  return createHandler({
    console: createConsole(wiring, wiring.identity),
    token: env.CONSOLE_TOKEN,
    unconfigured: env.GITHUB_TOKEN
      ? undefined
      : 'The GITHUB_TOKEN secret is not configured.',
    assets: (request) => env.ASSETS.fetch(request),
  });
}

export function consoleWorker(config: WorkerConfig) {
  const built: { handler?: (request: Request) => Promise<Response> } = {};
  return {
    fetch(request: Request, env: WorkerEnv): Promise<Response> {
      built.handler ??= workerHandler(
        env,
        {
          send: (url, init) => fetch(url, init),
          now: Date.now,
          sleep: () => Promise.reject(new Error('The console never waits')),
        },
        config
      );
      return built.handler(request);
    },
  };
}
