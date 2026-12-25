import { AsyncLocalStorage } from 'node:async_hooks';
import { scheduleOn } from '@libs/storage-scenarios-harness-ts/postgres-cluster';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { createRuntime } from 'emulates/s3';

export const BUCKET = 'shop-bucket';
export const CREDENTIAL = 'fixture';

export type ObjectTrouble =
  | 'request-lost'
  | 'answer-lost'
  | 'busy'
  | 'short-page'
  | 'body-breaks-off';

export type Call = { readonly user: number; troubles: number };

type Fetch = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

export type ObjectNetwork = {
  readonly perform: (call: Call, body: () => Promise<void>) => void;
  readonly fetch: Fetch;
  readonly arm: (user: number, trouble: ObjectTrouble) => void;
  readonly calm: () => void;
};

function isListing(request: Request): boolean {
  return new URL(request.url).searchParams.has('list-type');
}

function canHit(trouble: ObjectTrouble, request: Request): boolean {
  if (trouble === 'short-page') return isListing(request);
  if (trouble === 'body-breaks-off')
    return request.method === 'GET' && !isListing(request);
  return true;
}

function shortened(request: Request): Request {
  const url = new URL(request.url);
  url.searchParams.set('max-keys', '1');
  return new Request(url, { method: request.method, headers: request.headers });
}

async function brokenOff(response: Response): Promise<Response> {
  const bytes = await response.bytes();
  const arrived = bytes.slice(0, Math.floor(bytes.byteLength / 2));
  const parts = [arrived];
  return new Response(
    new ReadableStream<Uint8Array>({
      pull: (controller) => {
        const part = parts.pop();
        if (part === undefined) controller.error(new TypeError('terminated'));
        else controller.enqueue(part);
      },
    }),
    { status: response.status, headers: response.headers }
  );
}

const BUSY =
  '<?xml version="1.0" encoding="UTF-8"?><Error><Code>SlowDown</Code><Message>Please reduce your request rate.</Message></Error>';

type Service = (request: Request) => Promise<Response>;

async function answerOf(
  service: Service,
  request: Request,
  trouble: ObjectTrouble | null
): Promise<Response | null> {
  if (trouble === 'request-lost') return null;
  if (trouble === 'busy') return new Response(BUSY, { status: 503 });
  const response = await service(
    trouble === 'short-page' ? shortened(request) : request
  );
  if (trouble === 'answer-lost') return null;
  return trouble === 'body-breaks-off' && response.ok
    ? brokenOff(response)
    : response;
}

export function createObjectNetwork(session: Session): ObjectNetwork {
  const schedule = scheduleOn(session);
  const calls = new AsyncLocalStorage<Call>();
  const armed = new Map<number, ObjectTrouble>();
  const { now } = session.ports.clock;
  const runtime = createRuntime({
    clock: { now },
    seed: 1,
    buckets: [BUCKET],
    credentials: { [CREDENTIAL]: CREDENTIAL },
  });
  const take = (call: Call, request: Request): ObjectTrouble | null => {
    const trouble = armed.get(call.user);
    if (trouble === undefined || !canHit(trouble, request)) return null;
    armed.delete(call.user);
    if (trouble !== 'short-page') call.troubles += 1;
    return trouble;
  };
  return {
    perform: (call, body) =>
      schedule(() => {
        void calls.run(call, body);
      }),
    fetch: (input, init) => {
      const request = new Request(input, init);
      const call = calls.getStore();
      assert.defined(call, 'every request belongs to the call of one user');
      const answer = Promise.withResolvers<Response>();
      const deliver = (response: Response | null): void => {
        if (response === null) answer.reject(new TypeError('fetch failed'));
        else answer.resolve(response);
      };
      schedule(() => {
        void answerOf(runtime.fetch, request, take(call, request)).then(
          (response) => schedule(() => deliver(response))
        );
      });
      return answer.promise;
    },
    arm: (user, trouble) => {
      armed.set(user, trouble);
    },
    calm: () => armed.clear(),
  };
}
