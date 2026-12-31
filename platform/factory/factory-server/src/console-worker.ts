// @io-wall-ok clock network
import { fetchApi } from '@platform/factory-adapter-github-shared/api-fetch';
import { github } from '@platform/factory-adapter-github-shared/github';
import { createConsole } from '@platform/factory-shared/console';
import {
  type AccessKey,
  type AccessRule,
  accessIdentity,
  parseAccessKeys,
} from './access-token';
import { createHandler } from './console-http';
import type { FactoryConfig } from './factory-config';
import { parseSelection } from './provider-selection';
import { wire } from './wiring';

export type WorkerEnv = {
  readonly GITHUB_TOKEN?: string;
  readonly CONSOLE_TOKEN?: string;
  readonly ACCESS_ISSUER?: string;
  readonly ACCESS_AUDIENCE?: string;
  readonly FACTORY_REPO?: string;
  readonly ASSETS: { readonly fetch: (request: Request) => Promise<Response> };
};
type WorkerConfig = Pick<FactoryConfig, 'allow' | 'schedule' | 'github'>;
type WorkerHost = {
  readonly send: (url: string, init: RequestInit) => Promise<Response>;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
};

const KEYS_KEPT_MS = 600_000;
const ASSERTION = 'Cf-Access-Jwt-Assertion';

function accessRule(env: WorkerEnv): AccessRule | undefined {
  const { ACCESS_ISSUER: issuer, ACCESS_AUDIENCE: audience } = env;
  return issuer && audience ? { issuer, audience } : undefined;
}

function accessKeys(rule: AccessRule, host: WorkerHost) {
  const kept: { keys: readonly AccessKey[]; until: number } = {
    keys: [],
    until: 0,
  };
  return async (): Promise<readonly AccessKey[]> => {
    if (host.now() < kept.until) return kept.keys;
    const reply = await host.send(`${rule.issuer}/cdn-cgi/access/certs`, {
      method: 'GET',
    });
    kept.keys = parseAccessKeys(await reply.json());
    kept.until = host.now() + KEYS_KEPT_MS;
    return kept.keys;
  };
}

function signedIn(
  rule: AccessRule,
  host: WorkerHost,
  handler: (request: Request) => Promise<Response>
): (request: Request) => Promise<Response> {
  const keys = accessKeys(rule, host);
  return async (request) => {
    const token = request.headers.get(ASSERTION) ?? '';
    const person = token
      ? await accessIdentity(token, rule, await keys(), host.now())
      : undefined;
    return person === undefined
      ? new Response('Sign in to use the console.', { status: 403 })
      : handler(request);
  };
}

function unconfigured(env: WorkerEnv, rule: AccessRule | undefined) {
  if (!env.GITHUB_TOKEN) return 'The GITHUB_TOKEN secret is not configured.';
  if (rule === undefined && !env.CONSOLE_TOKEN)
    return 'Sign-in is not configured.';
  return undefined;
}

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
  const rule = accessRule(env);
  const handler = createHandler({
    console: createConsole(wiring, wiring.identity),
    token: env.CONSOLE_TOKEN,
    unconfigured: unconfigured(env, rule),
    assets: (request) => env.ASSETS.fetch(request),
  });
  return rule === undefined ? handler : signedIn(rule, host, handler);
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
