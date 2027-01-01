import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_PARAM,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import type { ServerHttp } from '@product/app-module-shared/sync';

export type HarnessAppBuild = 'current' | 'outdated';

const OUTDATED_SYNC_PROTOCOL = String(SYNC_PROTOCOL_VERSION - 1);

export function applySocketBuild(url: URL, build: HarnessAppBuild): void {
  if (build === 'outdated' && url.searchParams.has(SYNC_PROTOCOL_PARAM))
    url.searchParams.set(SYNC_PROTOCOL_PARAM, OUTDATED_SYNC_PROTOCOL);
}

export function syncProtocolHeaders(): Record<string, string> {
  return { [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION) };
}

export type HarnessAppBuilds = {
  readonly of: (clientId: string) => HarnessAppBuild;
  readonly set: (clientId: string, build: HarnessAppBuild) => Promise<void>;
  readonly watch: (
    clientId: string,
    listener: (build: HarnessAppBuild) => Promise<void>
  ) => () => void;
};

export function createHarnessAppBuilds(): HarnessAppBuilds {
  const outdated = new Set<string>();
  const listeners = new Map<
    string,
    Set<(build: HarnessAppBuild) => Promise<void>>
  >();
  return {
    of: (clientId) => (outdated.has(clientId) ? 'outdated' : 'current'),
    set: async (clientId, build) => {
      if (build === 'outdated') outdated.add(clientId);
      else outdated.delete(clientId);
      const watching = [...(listeners.get(clientId) ?? [])];
      await Promise.all(watching.map((listener) => listener(build)));
    },
    watch: (clientId, listener) => {
      const forClient = listeners.get(clientId) ?? new Set();
      listeners.set(clientId, forClient);
      forClient.add(listener);
      return () => {
        forClient.delete(listener);
        if (forClient.size === 0 && listeners.get(clientId) === forClient)
          listeners.delete(clientId);
      };
    },
  };
}

function outdatedInit(input: RequestInfo | URL, init?: RequestInit) {
  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined)
  );
  if (!headers.has(SYNC_PROTOCOL_HEADER)) return init;
  headers.set(SYNC_PROTOCOL_HEADER, OUTDATED_SYNC_PROTOCOL);
  return { ...init, headers };
}

export function appBuildFetch(
  builds: HarnessAppBuilds,
  clientId: string,
  inner: ServerHttp
): ServerHttp {
  return (input, init) =>
    builds.of(clientId) === 'outdated'
      ? inner(input, outdatedInit(input, init))
      : inner(input, init);
}

type PageSocket = new (address: string) => object;

type AppBuildPage = {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  WebSocket: PageSocket;
  __harnessAppBuild?: HarnessAppBuild;
  __harnessAppBuildSends?: true;
};

type SpokenProtocol = {
  readonly header: string;
  readonly param: string;
  readonly outdated: string;
};

function setPageAppBuild(
  page: AppBuildPage,
  build: HarnessAppBuild,
  { header, param, outdated }: SpokenProtocol
): void {
  page.__harnessAppBuild = build;
  if (page.__harnessAppBuildSends === true) return;
  page.__harnessAppBuildSends = true;
  const spokenAt = (address: string): string => {
    const url = new URL(address);
    if (page.__harnessAppBuild !== 'outdated' || !url.searchParams.has(param))
      return address;
    url.searchParams.set(param, outdated);
    return url.toString();
  };
  page.WebSocket = class extends page.WebSocket {
    constructor(address: string) {
      super(spokenAt(address));
    }
  };
  const sent = page.fetch;
  page.fetch = (input, init) => {
    if (page.__harnessAppBuild !== 'outdated')
      return sent.call(page, input, init);
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    if (!headers.has(header)) return sent.call(page, input, init);
    headers.set(header, outdated);
    return sent.call(page, input, { ...init, headers });
  };
}

export function pageAppBuildScript(build: HarnessAppBuild): string {
  const spoken: SpokenProtocol = {
    header: SYNC_PROTOCOL_HEADER,
    param: SYNC_PROTOCOL_PARAM,
    outdated: OUTDATED_SYNC_PROTOCOL,
  };
  const args = [build, spoken].map((arg) => JSON.stringify(arg));
  return `(${setPageAppBuild.toString()})(window, ${args.join(', ')})`;
}
