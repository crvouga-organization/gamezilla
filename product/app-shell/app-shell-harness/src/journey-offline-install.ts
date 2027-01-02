// @io-wall-ok filesystem dynamic
import { expect } from 'bun:test';
import { runInNewContext } from 'node:vm';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import { offlineWorkerSource } from '@product/test-world-harness/product-journey';

type FetchEvent = {
  request: { url: string; mode: string; method: string; destination: string };
  respondWith: (pending: Promise<Response>) => void;
};
export async function firstVisit() {
  const source = await Bun.file(
    `${findWorkspaceRoot(import.meta.dir)}/${offlineWorkerSource}`
  ).text();
  const origin = 'https://games.example';
  const files = new Map<string, Response>();
  let connected = false;
  let requests = 0;
  const fetch = async (from: string | Request) => {
    requests++;
    if (!connected) throw new Error('First visit is offline');
    const path = typeof from === 'string' ? from : new URL(from.url).pathname;
    return path.endsWith('.js')
      ? new Response('export {};', {
          headers: { 'Content-Type': 'text/javascript' },
        })
      : new Response('<script src="/client.js"></script>');
  };
  const caches = visitCaches(files);
  const handlers = new Map<
    string,
    (e: FetchEvent & { waitUntil: (p: Promise<void>) => void }) => void
  >();
  const self = {
    location: { origin },
    addEventListener: handlers.set.bind(handlers),
  };
  class LocalRequest extends Request {
    constructor(from: string | Request, init?: RequestInit) {
      super(typeof from === 'string' ? origin + from : from, init);
    }
  }
  runInNewContext(source, {
    self,
    navigator: { onLine: true },
    URL,
    caches,
    fetch,
    setTimeout: (resume: () => void) => {
      queueMicrotask(resume);
    },
    Request: LocalRequest,
    Response,
    release: { entry: '/client.js', paths: ['/client.js'], version: 'first' },
  });
  const visit = visitWith(handlers, origin);
  return {
    reopen: async () => {
      const before = requests;
      const response = await visit('fetch');
      return response === files.get('/') && before === requests;
    },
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

function visitCaches(files: Map<string, Response>) {
  return {
    match: (path: string) => files.get(path),
    delete: async () => {
      const kept = files.size > 0;
      files.clear();
      return kept;
    },
    open: async () => ({
      put: (path: string, response: Response) => files.set(path, response),
    }),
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
