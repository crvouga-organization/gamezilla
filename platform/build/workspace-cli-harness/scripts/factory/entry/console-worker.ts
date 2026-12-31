// @io-wall-ok clock network
import { fetchApi } from '../adapters/github/api-fetch';
import { github } from '../adapters/github/index';
import { createConsole } from '../app/console';
import { createHandler } from '../app/console-http';
import { allowed } from '../domain/edit-policy';

export type WorkerEnv = {
  readonly GITHUB_TOKEN?: string;
  readonly CONSOLE_TOKEN?: string;
  readonly FACTORY_REPO?: string;
  readonly ASSETS: { readonly fetch: (request: Request) => Promise<Response> };
};

export function workerHandler(
  env: WorkerEnv,
  send: (url: string, init: RequestInit) => Promise<Response>,
  now: () => number
): (request: Request) => Promise<Response> {
  const repository = env.FACTORY_REPO ?? '';
  const provider = github(fetchApi(env.GITHUB_TOKEN ?? '', send), {
    repository,
    runId: undefined,
    allow: allowed,
  });
  const pause = provider.pause();
  const selection = {
    tracker: 'github',
    pause: 'github',
    host: 'github',
    pipelines: 'github',
    settings: 'github',
  };
  return createHandler({
    console: createConsole(
      {
        pause,
        ...provider.host(() => pause.active()),
        ...provider.tracker(),
        pipelines: provider.pipelines(),
        settings: provider.settings(),
        clock: { now },
      },
      { name: repository, providers: selection, links: provider.links }
    ),
    token: env.CONSOLE_TOKEN,
    unconfigured: env.GITHUB_TOKEN
      ? undefined
      : 'The GITHUB_TOKEN secret is not configured.',
    assets: (request) => env.ASSETS.fetch(request),
  });
}

function isolate() {
  const built: { handler?: (request: Request) => Promise<Response> } = {};
  return {
    fetch(request: Request, env: WorkerEnv): Promise<Response> {
      built.handler ??= workerHandler(
        env,
        (url, init) => fetch(url, init),
        Date.now
      );
      return built.handler(request);
    },
  };
}

export default isolate();
