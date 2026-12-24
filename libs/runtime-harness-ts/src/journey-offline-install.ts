// @io-wall-ok filesystem dynamic
import { expect } from 'bun:test';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { offlineWorkerSource } from '@libs/harness-ts/product-journey';
import { findWorkspaceRoot } from '@pkgs/fs-server-ts/workspaces';

type FetchEvent = {
  request: { url: string; mode: string; method: string; destination: string };
  respondWith: (pending: Promise<Response>) => void;
};
export async function firstVisit() {
  const source = await Bun.file(
    join(findWorkspaceRoot(import.meta.dir), offlineWorkerSource)
  ).text();
  const origin = 'https://games.example';
  const files = new Map<string, Response>();
  let connected = false;
  const fetch = async () => {
    if (!connected) throw new Error('First visit is offline');
    return new Response('<script src="/client.js"></script>');
  };
  const caches = {
    match: (path: string) => files.get(path),
    open: async () => ({
      addAll: async (requests: Request[]) => {
        for (const request of requests)
          files.set(new URL(request.url).pathname, await fetch());
      },
      put: (path: string, response: Response) => files.set(path, response),
    }),
  };
  const handlers = new Map<
    string,
    (e: FetchEvent & { waitUntil: (p: Promise<void>) => void }) => void
  >();
  const self = {
    location: { origin },
    addEventListener: handlers.set.bind(handlers),
  };
  class LocalRequest extends Request {
    constructor(path: string, init: RequestInit) {
      super(origin + path, init);
    }
  }
  runInNewContext(source, {
    self,
    URL,
    caches,
    fetch,
    Request: LocalRequest,
    release: { entry: '/client.js', paths: ['/client.js'], version: 'first' },
  });
  const visit = visitWith(handlers, origin);
  return {
    offline: async () => {
      await expect(visit('fetch')).rejects.toThrow('First visit is offline');
      await expect(visit('install')).rejects.toThrow('First visit is offline');
      expect(files.size).toBe(0);
    },
    connect: async () => {
      connected = true;
      await visit('install');
      expect(files.has('/client.js')).toBe(true);
      expect(await visit('fetch')).toBe(files.get('/'));
      expect(files.get('/')?.ok).toBe(true);
    },
  };
}

function visitWith(
  handlers: Map<
    string,
    (e: FetchEvent & { waitUntil: (p: Promise<void>) => void }) => void
  >,
  origin: string
) {
  return async function visit(kind: 'install' | 'fetch') {
    let pending: Promise<void | Response> | undefined;
    const collect = (p: Promise<void | Response>) => {
      pending = p;
    };
    handlers.get(kind)?.({
      request: {
        url: origin + '/',
        method: 'GET',
        mode: 'navigate',
        destination: 'document',
      },
      respondWith: collect,
      waitUntil: collect,
    });
    if (!pending) throw new Error('The offline worker did not handle ' + kind);
    return pending;
  };
}
