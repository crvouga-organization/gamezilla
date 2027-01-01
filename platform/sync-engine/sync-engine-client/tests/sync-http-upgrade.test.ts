import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  createSyncHttpClient,
  SyncApiAuthError,
} from '@platform/sync-engine-client/sync-http-client';

function clientWithRefusal(
  reason: string,
  recover: boolean = false,
  rawBody?: string,
  options?: {
    readonly onAuthHttpStatus?: (status: number, accountId?: string) => void;
    readonly getFreshAuthToken?: (() => Promise<string | null>) | undefined;
    readonly getAccountId?: () => string | null;
    readonly onBeforeRefresh?: () => void;
  }
) {
  const { clock, timers } = createHarnessClock({ startMs: 10_000 });
  const requests: (string | null)[] = [];
  let refreshes = 0;
  const client = createSyncHttpClient({
    getBaseUrl: () => 'http://api.test',
    fetchFn: async (_input, init) => {
      requests.push(new Headers(init?.headers).get('Authorization'));
      if (recover && requests.length > 1)
        return Response.json({ responses: [{ status: 'not_modified' }] });
      return rawBody === undefined
        ? Response.json({ error: 'auth', reason }, { status: 401 })
        : new Response(rawBody, { status: 401 });
    },
    auth: {
      getAccountId: options?.getAccountId ?? (() => 'account'),
      getDeviceId: () => 'device',
      getSessionToken: () => 'saved-token',
    },
    getFreshAuthToken:
      options !== undefined && 'getFreshAuthToken' in options
        ? options.getFreshAuthToken
        : async () => {
            options?.onBeforeRefresh?.();
            refreshes++;
            return 'refreshed-token';
          },
    onAuthHttpStatus: options?.onAuthHttpStatus,
    timers,
    now: clock.now,
  });
  return { client, requests, refreshes: () => refreshes };
}

test.each(['query', 'mutations'] as const)(
  'a protocol upgrade refusal reaches %s without refreshing the session',
  async (operation) => {
    // regression: sync-upgrade-required-refreshes-session
    const host = clientWithRefusal('upgrade_required');
    const request: Promise<unknown> =
      operation === 'query'
        ? host.client.postQueries([{ name: 'client_config', params: {} }])
        : host.client.postMutations([]);
    const refusal: unknown = await request.catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(SyncApiAuthError);
    expect(refusal).toMatchObject({ reason: 'upgrade_required' });
    expect(host.refreshes()).toBe(0);
    expect(host.requests).toEqual(['Bearer saved-token']);
  }
);

test.each(['expired', 'revoked'])(
  'a %s session still refreshes and retries its query',
  async (reason) => {
    const host = clientWithRefusal(reason, true);
    expect(
      await host.client.postQueries([{ name: 'client_config', params: {} }])
    ).toEqual([{ status: 'not_modified' }]);
    expect(host.refreshes()).toBe(1);
    expect(host.requests).toEqual([
      'Bearer saved-token',
      'Bearer refreshed-token',
    ]);
  }
);

test.each(['null', '{', ''])(
  'a malformed 401 body %j still permits session renewal',
  async (body) => {
    // regression: sync-malformed-auth-refusal-refresh
    const host = clientWithRefusal('expired', true, body);
    expect(
      await host.client.postQueries([{ name: 'client_config', params: {} }])
    ).toEqual([{ status: 'not_modified' }]);
    expect(host.refreshes()).toBe(1);
    expect(host.requests).toHaveLength(2);
  }
);

test.each(['revoked', 'expired'] as const)(
  'an unrecoverable %s 401 notifies auth status once with the original account id',
  async (reason) => {
    const notices: Array<readonly [number, string | undefined]> = [];
    let activeAccount: string | null = 'account-1';
    const host = clientWithRefusal(reason, false, undefined, {
      getAccountId: () => activeAccount,
      onBeforeRefresh: () => {
        activeAccount = 'account-2';
      },
      onAuthHttpStatus: (status, accountId) =>
        notices.push([status, accountId]),
    });
    const refusal: unknown = await host.client
      .postQueries([{ name: 'client_config', params: {} }])
      .catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(SyncApiAuthError);
    expect(refusal).toMatchObject({ reason });
    expect(notices).toEqual([[401, 'account-1']]);
  }
);

test('a recoverable 401, upgrade refusal, or anonymous 401 does not notify auth invalidation', async () => {
  const notices: Array<readonly [number, string | undefined]> = [];
  const onAuthHttpStatus = (status: number, accountId?: string) =>
    notices.push([status, accountId]);

  const recovered = clientWithRefusal('expired', true, undefined, {
    onAuthHttpStatus,
  });
  await recovered.client.postQueries([{ name: 'client_config', params: {} }]);

  const upgrade = clientWithRefusal('upgrade_required', false, undefined, {
    onAuthHttpStatus,
  });
  await upgrade.client
    .postQueries([{ name: 'client_config', params: {} }])
    .catch(() => undefined);

  const anonymous = clientWithRefusal('expired', false, undefined, {
    getAccountId: () => null,
    getFreshAuthToken: undefined,
    onAuthHttpStatus,
  });
  await anonymous.client
    .postQueries([{ name: 'client_config', params: {} }])
    .catch(() => undefined);

  expect(notices).toEqual([]);
});

test('an unrecoverable 401 on mutations notifies auth status', async () => {
  const notices: Array<readonly [number, string | undefined]> = [];
  const host = clientWithRefusal('revoked', false, undefined, {
    getFreshAuthToken: undefined,
    onAuthHttpStatus: (status, accountId) => notices.push([status, accountId]),
  });
  const refusal: unknown = await host.client
    .postMutations([])
    .catch((error: unknown) => error);
  expect(refusal).toBeInstanceOf(SyncApiAuthError);
  expect(notices).toEqual([[401, 'account']]);
});

test('a token refresh cannot resend a cancelled upload', async () => {
  const controller = new AbortController();
  const host = clientWithRefusal('expired', true, undefined, {
    onBeforeRefresh: () => controller.abort(),
  });
  const upload = host.client.postMutations([], controller.signal);
  await expect(upload).rejects.toMatchObject({ name: 'AbortError' });
  expect(host.refreshes()).toBe(1);
  expect(host.requests).toEqual(['Bearer saved-token']);
});
