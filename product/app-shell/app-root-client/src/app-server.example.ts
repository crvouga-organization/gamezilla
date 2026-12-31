import type { ServerHttp } from '@product/app-module-shared/sync';

const JSON_HEADERS = { 'content-type': 'application/json' };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function readJsonBody(init: RequestInit | undefined): unknown {
  const body = init?.body;
  if (typeof body !== 'string' || body.length === 0) return null;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readJsonField(body: unknown, field: string): unknown {
  return isJsonRecord(body) ? body[field] : undefined;
}

function anonEnsureResponse(init: RequestInit | undefined): Response {
  const body = readJsonBody(init);
  const proposed = readJsonField(body, 'userId');
  return jsonResponse({
    userId: typeof proposed === 'string' ? proposed : 'harness-anon-user',
  });
}

export type ServerAnswers = Readonly<Record<string, unknown>>;

function queryBatchResponse(
  init: RequestInit | undefined,
  answers: ServerAnswers
): Response {
  const queries = readJsonField(readJsonBody(init), 'queries');
  const asked: readonly unknown[] = Array.isArray(queries) ? queries : [];
  return jsonResponse({
    responses: asked.map((query) => {
      const name = readJsonField(query, 'name');
      return typeof name === 'string' && name in answers
        ? {
            status: 'ok',
            checkpoint: '1',
            hash: name,
            result: {
              value: answers[name],
              sources: [],
              sourceAsOf: null,
              period: null,
            },
          }
        : { status: 'not_modified' };
    }),
  });
}

function mutationBatchResponse(
  init: RequestInit | undefined,
  now: () => number
): Response {
  const mutations = readJsonField(readJsonBody(init), 'mutations');
  const sent: readonly unknown[] = Array.isArray(mutations) ? mutations : [];
  return jsonResponse({
    ok: true,
    serverTimeMs: now(),
    ackSeq: 0,
    verdicts: sent.flatMap((mutation) => {
      const mutationId = readJsonField(mutation, 'id');
      return typeof mutationId === 'string'
        ? [{ mutationId, status: 'applied' }]
        : [];
    }),
  });
}

export type HarnessServerFetch = {
  readonly fetch: ServerHttp;
  readonly requests: readonly string[];
};

export function createHarnessServerFetch(
  serverUrl: string,
  now: () => number,
  answers: ServerAnswers = {}
): HarnessServerFetch {
  const requests: string[] = [];
  const route = (url: URL, init: RequestInit | undefined): Response => {
    switch (url.pathname) {
      case '/api/health':
        return jsonResponse({ ok: true });
      case '/api/identity/anon/ensure':
        return anonEnsureResponse(init);
      case '/api/query':
        return queryBatchResponse(init, answers);
      case '/api/mutations':
        return mutationBatchResponse(init, now);
      default:
        return jsonResponse({ error: 'not_found' }, 404);
    }
  };
  const fetch: ServerHttp = (input, init) => {
    const url = new URL(requestUrl(input), serverUrl);
    requests.push(url.pathname);
    return Promise.resolve(route(url, init));
  };
  return { fetch, requests };
}
