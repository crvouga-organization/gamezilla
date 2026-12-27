import { AsyncLocalStorage } from 'node:async_hooks';
import { assert } from '@platform/assert-shared/singleton';
import { scheduleOn } from '@platform/storage-scenarios-harness/postgres-cluster';
import {
  createFaultSlot,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { createRuntime } from 'emulates/s3';
import {
  createRequestRecorder,
  REQUEST_LOSSES,
  type RequestRecorder,
  requestChoice,
} from './request-faults';

export const BUCKET = 'shop-bucket';
export const CREDENTIAL = 'fixture';

const REQUEST_FAULTS = [...REQUEST_LOSSES, 'storeIsBusy'] as const;
export const OBJECT_TROUBLES = [
  ...REQUEST_FAULTS,
  'pageIsShort',
  'bodyBreaksOff',
] as const;
export type ObjectTrouble = (typeof OBJECT_TROUBLES)[number];

export type Call = { readonly user: number; troubles: number };

type Fetch = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

export type ObjectNetwork = {
  readonly perform: (call: Call, body: () => Promise<void>) => void;
  readonly fetch: Fetch;
  readonly arm: (user: number, trouble: ObjectTrouble, at?: number) => void;
  readonly watchFaults: () => ReturnType<FaultRecorder['watch']>;
  readonly calm: () => void;
};

function responseFault(request: Request) {
  if (new URL(request.url).searchParams.has('list-type')) return 'pageIsShort';
  return request.method === 'GET' ? 'bodyBreaksOff' : null;
}

function shortened(request: Request): Request {
  const url = new URL(request.url);
  url.searchParams.set('max-keys', '1');
  return new Request(url, { method: request.method, headers: request.headers });
}

async function brokenOff(
  response: Response,
  fire: () => void
): Promise<Response> {
  const bytes = await response.bytes();
  const arrived = bytes.slice(0, Math.floor(bytes.byteLength / 2));
  const parts = [arrived];
  return new Response(
    new ReadableStream<Uint8Array>({
      pull: (controller) => {
        const part = parts.pop();
        if (part !== undefined) controller.enqueue(part);
        else {
          fire();
          controller.error(new TypeError('terminated'));
        }
      },
    }),
    { status: response.status, headers: response.headers }
  );
}

const BUSY =
  '<?xml version="1.0" encoding="UTF-8"?><Error><Code>SlowDown</Code><Message>Please reduce your request rate.</Message></Error>';

type Service = (request: Request) => Promise<Response>;

type Slot = ReturnType<typeof createFaultSlot<ObjectTrouble>>;

async function hasMoreKeys(response: Response, limited: boolean) {
  const page = await response.clone().text();
  if (limited) return page.includes('<IsTruncated>true</IsTruncated>');
  return Number(/<KeyCount>(\d+)<\/KeyCount>/.exec(page)?.[1] ?? 0) > 1;
}

function intercept(
  recorder: RequestRecorder,
  slot: Slot,
  call: Call,
  request: Request
) {
  const { user } = call;
  const extra = responseFault(request);
  const pending = slot.pending();
  const available = recorder.visitCaller(user, pending !== null);
  if (available)
    slot.offer(
      `request-${String(user)}`,
      REQUEST_FAULTS.map((action) => ({
        ...requestChoice(action),
        args: [user],
      }))
    );
  const position =
    available && extra ? recorder.count(`${extra}-${String(user)}`) : undefined;
  const taken = slot.take(
    pending === extra ||
      (pending !== 'pageIsShort' && pending !== 'bodyBreaksOff')
  );
  return {
    trouble: taken?.value,
    fire() {
      if (taken && taken.value !== 'pageIsShort') call.troubles++;
      taken?.fire();
    },
    async inspect(response: Response) {
      if (!response.ok || !extra || !recorder.active()) return;
      if (extra === 'pageIsShort') {
        const limited = taken?.value === extra;
        if (!(await hasMoreKeys(response, limited))) return;
        if (limited) taken.fire();
      }
      if (position !== undefined)
        recorder.visit(
          extra,
          position === 1 ? [user] : [user, position],
          false
        );
    },
  };
}

async function answerOf(
  service: Service,
  request: Request,
  { trouble, fire, inspect }: ReturnType<typeof intercept>
): Promise<Response | null> {
  if (trouble === 'requestIsLost' || trouble === 'storeIsBusy') {
    fire();
    return trouble === 'storeIsBusy'
      ? new Response(BUSY, { status: 503 })
      : null;
  }
  const response = await service(
    trouble === 'pageIsShort' ? shortened(request) : request
  );
  if (trouble === 'answerIsLost') {
    fire();
    return null;
  }
  await inspect(response);
  return trouble === 'bodyBreaksOff' && response.ok
    ? brokenOff(response, fire)
    : response;
}

export function createObjectNetwork(session: Session): ObjectNetwork {
  const schedule = scheduleOn(session);
  const calls = new AsyncLocalStorage<Call>();
  const recorder = createRequestRecorder();
  const slots = new Map<number, Slot>();
  const forUser = (user: number): Slot => {
    const current = slots.get(user);
    if (current) return current;
    const slot = createFaultSlot<ObjectTrouble>(recorder);
    slots.set(user, slot);
    return slot;
  };
  const { now } = session.ports.clock;
  const runtime = createRuntime({
    clock: { now },
    seed: 1,
    buckets: [BUCKET],
    credentials: { [CREDENTIAL]: CREDENTIAL },
  });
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
        void answerOf(
          runtime.fetch,
          request,
          intercept(recorder, forUser(call.user), call, request)
        ).then((response) => schedule(() => deliver(response)));
      });
      return answer.promise;
    },
    arm: (user, action, at) =>
      forUser(user).expect(
        action,
        { ...requestChoice(action), args: [user] },
        at
      ),
    watchFaults: () => recorder.watch(...OBJECT_TROUBLES),
    calm: () => slots.clear(),
  };
}
