import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  postWithdrawal,
  type WithdrawalRequest,
} from '@platform/sync-engine-client/post-withdrawal';
import {
  type CreateSyncHttpClientOptions,
  type GetFreshAuthToken,
  SyncApiAuthError,
} from '@platform/sync-engine-client/sync-http-client';
import {
  type MutationBatchResponse,
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
  WITHDRAWAL_PATH,
} from '@platform/sync-engine-shared/v2';

const request: WithdrawalRequest = {
  id: 'withdraw-1',
  name: 'retract@v1',
  args: JSON.stringify({ target: 'open-1' }),
};
const applied = { mutationId: request.id, status: 'applied' } as const;
const ack: MutationBatchResponse = {
  ok: true,
  ackSeq: 1,
  serverTimeMs: 5_000,
  verdicts: [applied],
};

function fixture(
  reply: () => Response | Promise<Response> = () => Response.json(ack)
) {
  const { clock, timers } = createHarnessClock({ startMs: 1_000 });
  const controller = new AbortController();
  const owner: Record<'account' | 'device' | 'token', string | null> = {
    account: 'alice',
    device: 'alice-phone',
    token: 'alice-token',
  };
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const options: CreateSyncHttpClientOptions = {
    getBaseUrl: () => 'https://api.test',
    paths: { query: '/query', mutations: '/generic-upload' },
    getMux: () => {
      throw new Error('A withdrawal cannot wait for the sync socket');
    },
    auth: {
      getAccountId: () => owner.account,
      getDeviceId: () => owner.device,
      getSessionToken: () => owner.token,
    },
    fetchFn: async (input, init) => {
      calls.push({ url: String(input), init });
      return reply();
    },
    now: clock.now,
    timers,
  };
  const send = (getFreshAuthToken?: GetFreshAuthToken) =>
    postWithdrawal(
      { ...options, getFreshAuthToken },
      request,
      controller.signal
    );
  return { calls, clock, controller, options, owner, send };
}

test('a withdrawal waits for a reachable origin without joining the mutation queue', async () => {
  const { controller, calls, options } = fixture();
  const ready = Promise.withResolvers<void>();
  const { signal } = controller;
  let waiting = false;
  const result = postWithdrawal(
    {
      ...options,
      waitUntilAvailable: (received) => {
        expect(received).toBe(signal);
        waiting = true;
        return ready.promise;
      },
    },
    request,
    signal
  );
  await Promise.resolve();
  expect(waiting).toBe(true);
  expect(calls).toHaveLength(0);
  ready.resolve();
  expect(await result).toEqual(applied);
  expect(calls).toHaveLength(1);
});

test.each(['account', 'device', 'aborted'] as const)(
  'a change to %s while offline prevents a withdrawal before authentication',
  async (key) => {
    const { controller, calls, options, owner } = fixture();
    const ready = Promise.withResolvers<void>();
    let tokenChecks = 0;
    owner.token = null;
    const result = postWithdrawal(
      {
        ...options,
        waitUntilAvailable: () => ready.promise,
        getFreshAuthToken: async () => {
          tokenChecks++;
          return 'another-token';
        },
      },
      request,
      controller.signal
    );
    if (key === 'aborted') controller.abort();
    else owner[key] = 'changed';
    ready.resolve();
    if (key === 'aborted')
      await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    else await expectExpired(result);
    expect(tokenChecks).toBe(0);
    expect(calls).toHaveLength(0);
  }
);

async function awaitingReply() {
  const started = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<Response>();
  const host = fixture(() => {
    started.resolve();
    return reply.promise;
  });
  const result = host.send();
  await Promise.race([started.promise, result]);
  return {
    ...host,
    result,
    acknowledge: () => reply.resolve(Response.json(ack)),
  };
}

async function expectExpired(result: Promise<unknown>) {
  await expect(result).rejects.toBeInstanceOf(SyncApiAuthError);
  await expect(result).rejects.toMatchObject({ reason: 'expired' });
}

test('a withdrawal bypasses the mux and generic upload with one authenticated, independent command', async () => {
  const host = fixture();
  host.clock.advance(34);
  expect(await host.send()).toEqual(applied);
  expect(host.calls.map((call) => call.url)).toEqual([
    `https://api.test/api${WITHDRAWAL_PATH}`,
  ]);
  const init = present(host.calls[0]?.init, 'the withdrawal request');
  expect(init.method).toBe('POST');
  expect(init.signal).toBe(host.controller.signal);
  const headers = new Headers(init.headers);
  expect(headers.get('content-type')).toBe('application/json');
  expect(headers.get(SYNC_PROTOCOL_HEADER)).toBe(String(SYNC_PROTOCOL_VERSION));
  expect(headers.get('authorization')).toBe('Bearer alice-token');
  expect(headers.get('x-anon-id')).toBe(host.owner.device);
  expect(JSON.parse(String(init.body))).toEqual({
    commands: [
      {
        ...request,
        clientId: host.owner.device,
        queueId: request.id,
        seq: 1,
        createdAt: new Date(host.clock.now()).toISOString(),
        originTraceparent: null,
      },
    ],
  });
});

test('a refused withdrawal returns the original server verdict without another upload', async () => {
  const refusal = {
    mutationId: request.id,
    status: 'rejected',
    code: 'DENIED',
    message: 'Access denied.',
    meta: { target: 'open-1' },
  } as const;
  const host = fixture(() => Response.json({ ...ack, verdicts: [refusal] }));
  expect(await host.send()).toEqual(refusal);
  expect(host.calls).toHaveLength(1);
});

test.each([
  ['an earlier sequence', { ackSeq: 0 }],
  ['a higher sequence', { ackSeq: 2 }],
  ['a failed batch', { ok: false }],
  ['a missing verdict', { verdicts: [] }],
  ['a duplicate verdict', { verdicts: [applied, applied] }],
  ['a wrong request id', { verdicts: [{ ...applied, mutationId: 'other' }] }],
  ['an incomplete refusal', { verdicts: [{ ...applied, status: 'rejected' }] }],
] as const)('%s cannot acknowledge a withdrawal', async (_, invalid) => {
  const host = fixture(() => Response.json({ ...ack, ...invalid }));
  await expect(host.send()).rejects.toThrow('not acknowledged');
  expect(host.calls).toHaveLength(1);
});

test('an already aborted withdrawal never reaches authentication or fetch', async () => {
  const host = fixture();
  host.owner.account = null;
  const reason = new Error('left before sending');
  host.controller.abort(reason);
  await expect(host.send()).rejects.toBe(reason);
  expect(host.calls).toHaveLength(0);
});

test('aborting during token renewal prevents dispatch', async () => {
  const host = fixture();
  host.owner.token = null;
  const result = host.send(async () => {
    host.controller.abort();
    return 'fresh-token';
  });
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
  expect(host.calls).toHaveLength(0);
  expect(host.clock.pendingOneShotCount()).toBe(0);
});

test('a late acknowledgement cannot complete an aborted withdrawal', async () => {
  const host = await awaitingReply();
  const reason = new Error('left during upload');
  host.controller.abort(reason);
  host.acknowledge();
  await expect(host.result).rejects.toBe(reason);
  expect(host.calls).toHaveLength(1);
});

test('a failed fetch propagates the transport error without a second upload', async () => {
  const failure = new TypeError('offline');
  const host = fixture(() => Promise.reject(failure));
  await expect(host.send()).rejects.toBe(failure);
  expect(host.calls).toHaveLength(1);
});

test('a failed HTTP response cannot acknowledge a withdrawal even with a valid verdict', async () => {
  const host = fixture(() => Response.json(ack, { status: 503 }));
  await expect(host.send()).rejects.toMatchObject({ status: 503 });
  expect(host.calls).toHaveLength(1);
});

for (const key of ['account', 'device'] as const) {
  test(`a missing ${key} prevents the withdrawal from being sent`, async () => {
    const host = fixture();
    host.owner[key] = null;
    await expectExpired(host.send());
    expect(host.calls).toHaveLength(0);
  });

  test(`changing the ${key} during authentication blocks dispatch`, async () => {
    const host = fixture();
    host.owner.token = null;
    const result = host.send(async () => {
      host.owner[key] = 'other';
      return 'other-token';
    });
    await expectExpired(result);
    expect(host.calls).toHaveLength(0);
    expect(host.clock.pendingOneShotCount()).toBe(0);
  });

  test(`changing the ${key} during upload invalidates the acknowledgement`, async () => {
    const host = await awaitingReply();
    host.owner[key] = 'other';
    host.acknowledge();
    await expectExpired(host.result);
    expect(host.calls).toHaveLength(1);
  });
}
