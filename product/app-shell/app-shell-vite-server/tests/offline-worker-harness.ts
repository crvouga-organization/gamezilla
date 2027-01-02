export const FIRST_SCRIPT = '/assets/index-12345678.js';

export function createWorkerHarness(
  mockFetch: (input: Request | string) => Promise<Response>,
  paths: string[] = [FIRST_SCRIPT]
) {
  const listeners = new Map<string, (event: unknown) => void>();
  const stored = new Map<string, Response>();
  const batches: string[][] = [];
  const cacheHandle = {
    addAll: async (requests: Request[]) => {
      batches.push(requests.map((request) => new URL(request.url).pathname));
    },
    put: async (key: string, response: Response) => {
      stored.set(key, response);
    },
  };
  const sandbox = {
    self: {
      location: { origin: 'https://example.test' },
      addEventListener: (type: string, fn: (event: unknown) => void) => {
        listeners.set(type, fn);
      },
      clients: { claim: async () => undefined },
      skipWaiting: async () => undefined,
    },
    caches: {
      open: async () => cacheHandle,
      keys: async () => [],
      delete: async () => true,
      match: async (path: string) => stored.get(path),
    },
    fetch: mockFetch,
    Request: class extends Request {
      constructor(input: string | URL | Request, init?: RequestInit) {
        super(
          typeof input === 'string'
            ? new URL(input, 'https://example.test')
            : input,
          init
        );
      }
    },
    Response,
    URL,
    release: {
      version: 'v1',
      entry: FIRST_SCRIPT,
      paths,
    },
    setTimeout: (fn: () => void) => fn(),
  };
  return { listeners, stored, sandbox, batches, cacheHandle };
}
