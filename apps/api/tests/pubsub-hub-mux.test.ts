// @io-wall-ok network
import { expect, test } from 'bun:test';
import { PubSubHub, sanitizeMuxUpgradeRequest } from '@apps/api/pubsub-hub';
import type { HubDurableObjectState } from '@platform/pubsub-websocket-server/durable-object-hub';
import {
  HUB_MUX_HEADER,
  HUB_MUX_IDENTITY_HEADER,
} from '@platform/pubsub-websocket-server/hub-headers';
import {
  encodeHubGrants,
  HUB_GRANTS_HEADER,
  HUB_PUBLISH_PATH,
} from '@platform/pubsub-websocket-server/hub-http';
import {
  encodeHubMuxIdentity,
  type HubMuxIdentity,
  WS_CLOSE_AUTH_REVOKED,
} from '@platform/pubsub-websocket-server/hub-listen-only';
import {
  MUX_PROTOCOL_VERSION,
  parseHubFrame,
} from '@platform/pubsub-websocket-shared/wire';
import {
  bucketPercentage,
  FEATURE_FLAGS,
  isFeatureFlagEnabled,
} from '@product/app-config-shared/feature-flags';
import {
  type FeatureFlagRegistry,
  isMuxEnabledForSubject,
  isMuxFlagKilled,
  MUX_SESSION_WS_FLAG,
  resolveMuxSubjectId,
} from '@product/app-root-shared/feature-flags';
import { RESERVE_OPPONENT_SEARCH } from '@product/app-root-shared/live-requests';

const ALICE: HubMuxIdentity = {
  actorId: 'acct-alice',
  deviceId: '0b6f6a52-5f0e-4a39-9d1c-2f7f3f1f7a10',
  accountId: 'acct-alice',
};

function makeMuxRegistry(
  rolloutPercentage: number,
  options?: {
    readonly killed?: boolean;
    readonly defaultEnabled?: boolean;
    readonly allowSubjects?: readonly string[];
  }
): FeatureFlagRegistry {
  return {
    [MUX_SESSION_WS_FLAG]: {
      key: MUX_SESSION_WS_FLAG,
      defaultEnabled: options?.defaultEnabled ?? false,
      description: 'canary rollout test registry',
      owner: 'platform',
      rolloutPercentage,
      killed: options?.killed ?? false,
      ...(options?.allowSubjects === undefined
        ? {}
        : { allowSubjects: options.allowSubjects }),
    },
  };
}

function makeUpgradeRequest(
  identity: HubMuxIdentity | null,
  options?: {
    readonly grants?: readonly string[];
    readonly rawIdentity?: string;
    readonly includeMuxHeader?: boolean;
  }
): Request {
  const headers = new Headers({
    upgrade: 'websocket',
    [HUB_GRANTS_HEADER]: encodeHubGrants(options?.grants ?? []),
  });
  if (options?.includeMuxHeader !== false) {
    headers.set(HUB_MUX_HEADER, '1');
  }
  if (options?.rawIdentity !== undefined) {
    headers.set(HUB_MUX_IDENTITY_HEADER, options.rawIdentity);
  } else if (identity !== null) {
    headers.set(HUB_MUX_IDENTITY_HEADER, encodeHubMuxIdentity(identity));
  }
  return new Request('https://api.example.test/api/pubsub', { headers });
}

type FakeHibernatableSocket = {
  readonly ws: WebSocket;
  readonly sent: string[];
  readonly closes: { readonly code: number; readonly reason: string }[];
  readonly tags: string[];
  frames(): ReturnType<typeof parseHubFrame>[];
};

function makeFakeSocket(): FakeHibernatableSocket {
  const sent: string[] = [];
  const closes: { readonly code: number; readonly reason: string }[] = [];
  const tags: string[] = [];
  let attachment: unknown = null;
  const socket: unknown = Object.assign(Object.create(WebSocket.prototype), {
    send: (raw: string) => {
      sent.push(raw);
    },
    close: (code = 1000, reason = '') => {
      closes.push({ code, reason });
    },
    serializeAttachment: (value: unknown) => {
      attachment = value;
    },
    deserializeAttachment: () => attachment,
  });
  if (!(socket instanceof WebSocket)) throw new Error('Missing fake socket');
  return {
    ws: socket,
    sent,
    closes,
    tags,
    frames: () => sent.map((raw) => parseHubFrame(raw)),
  };
}

function makeFakeDoState(): {
  readonly state: HubDurableObjectState;
  readonly track: (socket: FakeHibernatableSocket) => void;
} {
  const storageData = new Map<string, unknown>();
  const sockets: FakeHibernatableSocket[] = [];
  const findByWs = (ws: WebSocket) => sockets.find((entry) => entry.ws === ws);
  return {
    track: (socket) => {
      sockets.push(socket);
    },
    state: {
      storage: {
        get: async (key) => storageData.get(key),
        put: async (entries) => {
          for (const [key, value] of Object.entries(entries)) {
            storageData.set(key, value);
          }
        },
        delete: async (keys) => {
          let removed = 0;
          for (const key of keys) {
            if (storageData.delete(key)) removed += 1;
          }
          return removed;
        },
        list: async ({ prefix }) => {
          const out = new Map<string, unknown>();
          for (const [key, value] of storageData.entries()) {
            if (key.startsWith(prefix)) out.set(key, value);
          }
          return out;
        },
      },
      acceptWebSocket: (ws, tags = []) => {
        const found = findByWs(ws);
        if (found !== undefined) found.tags.push(...tags);
      },
      getWebSockets: (tag) =>
        sockets
          .filter((entry) => tag === undefined || entry.tags.includes(tag))
          .map((entry) => entry.ws),
    },
  };
}

async function openUpgradeSocket(
  hub: PubSubHub,
  fixture: ReturnType<typeof makeFakeDoState>,
  identity: HubMuxIdentity | null,
  grants: readonly string[]
): Promise<{
  readonly server: FakeHibernatableSocket;
  readonly status: number;
}> {
  const server = makeFakeSocket();
  const client = makeFakeSocket();
  fixture.track(server);
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'WebSocketPair');
  Reflect.set(globalThis, 'WebSocketPair', function FakeWebSocketPair() {
    return [client.ws, server.ws];
  });
  try {
    const response = await hub.fetch(makeUpgradeRequest(identity, { grants }));
    return { server, status: response.status };
  } finally {
    if (previous) Object.defineProperty(globalThis, 'WebSocketPair', previous);
    else Reflect.deleteProperty(globalThis, 'WebSocketPair');
  }
}

function pickSubjects(
  rolloutPercentage: number,
  wantOn: boolean
): readonly string[] {
  const matched: string[] = [];
  for (let i = 0; i < 200; i += 1) {
    const id = `acct-subject-${String(i)}`;
    const bucket = bucketPercentage(MUX_SESSION_WS_FLAG, id);
    if (bucket < rolloutPercentage === wantOn) matched.push(id);
  }
  return matched;
}

test('mux_session_ws is at 100% rollout with defaultEnabled false and fails closed without subjectId', () => {
  expect(FEATURE_FLAGS.mux_session_ws.defaultEnabled).toBe(false);
  expect(FEATURE_FLAGS.mux_session_ws.rolloutPercentage).toBe(100);
  expect(FEATURE_FLAGS.mux_session_ws.killed).toBe(false);
  expect(isFeatureFlagEnabled(MUX_SESSION_WS_FLAG)).toBe(false);
  expect(isFeatureFlagEnabled(MUX_SESSION_WS_FLAG, { subjectId: '   ' })).toBe(
    false
  );
  expect(
    isFeatureFlagEnabled(MUX_SESSION_WS_FLAG, { subjectId: ALICE.accountId })
  ).toBe(true);
});

test('socket sync respects the kill switch and subject overrides', () => {
  expect(isMuxFlagKilled({})).toBe(false);
  expect(isMuxFlagKilled({ mux_session_ws: false })).toBe(true);
  expect(isMuxFlagKilled({ mux_session_ws: true }, {})).toBe(true);
  expect(
    isMuxFlagKilled(
      { mux_session_ws: true },
      makeMuxRegistry(100, { killed: true })
    )
  ).toBe(true);

  expect(resolveMuxSubjectId({ accountId: '   ', actorId: 'anon-1' })).toBe(
    'anon-1'
  );
  expect(resolveMuxSubjectId({ accountId: '  ', actorId: '  ' })).toBeNull();
  expect(isMuxEnabledForSubject(null, { mux_session_ws: true })).toBe(false);
  expect(
    isMuxEnabledForSubject(
      { accountId: '   ', actorId: '   ' },
      { mux_session_ws: true },
      makeMuxRegistry(100)
    )
  ).toBe(false);
  expect(
    isMuxEnabledForSubject(
      { accountId: null, actorId: '  ' },
      {},
      makeMuxRegistry(100)
    )
  ).toBe(false);
  expect(
    isMuxEnabledForSubject(
      { accountId: 'vip', actorId: 'vip' },
      {},
      makeMuxRegistry(0, { allowSubjects: ['vip'] })
    )
  ).toBe(true);
  expect(
    isMuxEnabledForSubject(
      { accountId: 'vip', actorId: 'vip' },
      { mux_session_ws: false },
      makeMuxRegistry(0, { allowSubjects: ['vip'] })
    )
  ).toBe(false);
  expect(
    isMuxEnabledForSubject(
      { accountId: 'vip', actorId: 'vip' },
      { mux_session_ws: true },
      makeMuxRegistry(100, { killed: true, allowSubjects: ['vip'] })
    )
  ).toBe(false);
});

test('sanitizeMuxUpgradeRequest honors 100% rollout, kill switch, and missing identity', () => {
  const defaultOn = sanitizeMuxUpgradeRequest(makeUpgradeRequest(ALICE), {});
  expect(defaultOn.headers.get(HUB_MUX_HEADER)).toBe('1');
  expect(defaultOn.headers.get(HUB_MUX_IDENTITY_HEADER)).not.toBeNull();

  const overrideOff = sanitizeMuxUpgradeRequest(makeUpgradeRequest(ALICE), {
    FEATURE_FLAG_OVERRIDES: JSON.stringify({ mux_session_ws: false }),
  });
  expect(overrideOff.headers.get(HUB_MUX_HEADER)).toBeNull();
  expect(overrideOff.headers.get(HUB_MUX_IDENTITY_HEADER)).toBeNull();

  const killedBeatsOverride = sanitizeMuxUpgradeRequest(
    makeUpgradeRequest(ALICE),
    { FEATURE_FLAG_OVERRIDES: JSON.stringify({ mux_session_ws: true }) },
    makeMuxRegistry(100, { killed: true })
  );
  expect(killedBeatsOverride.headers.get(HUB_MUX_HEADER)).toBeNull();
  expect(killedBeatsOverride.headers.get(HUB_MUX_IDENTITY_HEADER)).toBeNull();

  const missingIdentityDefault = sanitizeMuxUpgradeRequest(
    makeUpgradeRequest(null),
    {}
  );
  expect(missingIdentityDefault.headers.get(HUB_MUX_HEADER)).toBeNull();
  expect(
    missingIdentityDefault.headers.get(HUB_MUX_IDENTITY_HEADER)
  ).toBeNull();

  const missingIdentity = sanitizeMuxUpgradeRequest(
    makeUpgradeRequest(null),
    { FEATURE_FLAG_OVERRIDES: JSON.stringify({ mux_session_ws: true }) },
    makeMuxRegistry(100)
  );
  expect(missingIdentity.headers.get(HUB_MUX_HEADER)).toBeNull();

  const blankIdentity = sanitizeMuxUpgradeRequest(
    makeUpgradeRequest({
      actorId: '   ',
      deviceId: '0b6f6a52-5f0e-4a39-9d1c-2f7f3f1f7a10',
      accountId: '   ',
    }),
    { FEATURE_FLAG_OVERRIDES: JSON.stringify({ mux_session_ws: true }) },
    makeMuxRegistry(100)
  );
  expect(blankIdentity.headers.get(HUB_MUX_HEADER)).toBeNull();

  const malformedIdentity = sanitizeMuxUpgradeRequest(
    makeUpgradeRequest(null, { rawIdentity: '{not-json' }),
    { FEATURE_FLAG_OVERRIDES: JSON.stringify({ mux_session_ws: true }) },
    makeMuxRegistry(100)
  );
  expect(malformedIdentity.headers.get(HUB_MUX_HEADER)).toBeNull();
});

test('mux rollout is deterministic by subject across devices', () => {
  const partial = makeMuxRegistry(50);
  let enabledCount = 0;
  for (let i = 0; i < 100; i += 1) {
    const accountId = `user-${String(i)}`;
    const first = sanitizeMuxUpgradeRequest(
      makeUpgradeRequest({ actorId: accountId, deviceId: 'dev-a', accountId }),
      {},
      partial
    );
    const secondDevice = sanitizeMuxUpgradeRequest(
      makeUpgradeRequest({ actorId: accountId, deviceId: 'dev-b', accountId }),
      {},
      partial
    );
    const blankAccountFallback = sanitizeMuxUpgradeRequest(
      makeUpgradeRequest({
        actorId: accountId,
        deviceId: 'dev-c',
        accountId: '  ',
      }),
      {},
      partial
    );
    const anonActor = sanitizeMuxUpgradeRequest(
      makeUpgradeRequest({
        actorId: accountId,
        deviceId: 'dev-d',
        accountId: null,
      }),
      {},
      partial
    );
    const expected = bucketPercentage(MUX_SESSION_WS_FLAG, accountId) < 50;
    expect(first.headers.get(HUB_MUX_HEADER) === '1').toBe(expected);
    expect(secondDevice.headers.get(HUB_MUX_HEADER) === '1').toBe(expected);
    expect(blankAccountFallback.headers.get(HUB_MUX_HEADER) === '1').toBe(
      expected
    );
    expect(anonActor.headers.get(HUB_MUX_HEADER) === '1').toBe(expected);
    if (expected) enabledCount += 1;
  }
  expect(enabledCount).toBeGreaterThan(25);
  expect(enabledCount).toBeLessThan(75);
});

async function publishToHub(
  hub: PubSubHub,
  topic: string,
  payload: unknown
): Promise<Response> {
  return hub.fetch(
    new Request(`https://pubsub-hub${HUB_PUBLISH_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic, data: JSON.stringify(payload) }),
    })
  );
}

async function openMixedSockets() {
  const onId = pickSubjects(50, true)[0] ?? '';
  const offId = pickSubjects(50, false)[0] ?? '';
  expect(onId.length > 0 && offId.length > 0).toBe(true);
  const fixture = makeFakeDoState();
  const hub = new PubSubHub(fixture.state, {}, { flags: makeMuxRegistry(50) });

  const onSocket = await openUpgradeSocket(
    hub,
    fixture,
    { actorId: onId, deviceId: 'dev-on', accountId: onId },
    [`user:${onId}`, 'shared:room']
  );
  const offSocket = await openUpgradeSocket(
    hub,
    fixture,
    { actorId: offId, deviceId: 'dev-off', accountId: offId },
    [`user:${offId}`, 'shared:room']
  );
  const noIdSocket = await openUpgradeSocket(hub, fixture, null, [
    'shared:room',
  ]);
  expect(onSocket.status).toBe(101);
  expect(offSocket.status).toBe(101);
  expect(noIdSocket.status).toBe(101);
  expect(onSocket.server.frames()[0]).toEqual({
    op: 'grants',
    topics: [`user:${onId}`, 'shared:room'],
    mux: MUX_PROTOCOL_VERSION,
    requestNames: [RESERVE_OPPONENT_SEARCH],
    grantsRefresh: true,
  });
  expect(offSocket.server.frames()[0]).toEqual({
    op: 'grants',
    topics: [`user:${offId}`, 'shared:room'],
  });
  expect(noIdSocket.server.frames()[0]).toEqual({
    op: 'grants',
    topics: ['shared:room'],
  });

  return { hub, onSocket, offSocket };
}

test('PubSubHub mixes mux-ON and mux-OFF sockets deterministically', async () => {
  const { hub, onSocket, offSocket } = await openMixedSockets();
  await hub.webSocketMessage(
    onSocket.server.ws,
    JSON.stringify({ op: 'sub', topic: 'shared:room' })
  );
  await hub.webSocketMessage(
    offSocket.server.ws,
    JSON.stringify({ op: 'sub', topic: 'shared:room' })
  );
  const pubRes = await publishToHub(hub, 'shared:room', { ok: true });
  expect(pubRes.status).toBe(204);
  expect(onSocket.server.frames().at(-1)).toEqual({
    op: 'msg',
    topic: 'shared:room',
    data: '{"ok":true}',
  });
  expect(offSocket.server.frames().at(-1)).toEqual({
    op: 'msg',
    topic: 'shared:room',
    data: '{"ok":true}',
  });

  await hub.webSocketMessage(
    offSocket.server.ws,
    JSON.stringify({ op: 'sync.q', id: 'q1', batch: { queries: [] } })
  );
  await hub.webSocketMessage(
    offSocket.server.ws,
    JSON.stringify({ op: 'grants.refresh' })
  );
  expect(offSocket.server.closes).toEqual([
    { code: 1008, reason: 'mux not enabled' },
    { code: 1008, reason: 'mux not enabled' },
  ]);
  expect(onSocket.server.closes).toEqual([]);
});

test('PubSubHub preserves auth.revoked and 4401 under partial rollout', async () => {
  const onId = pickSubjects(50, true)[0] ?? '';
  const fixture = makeFakeDoState();
  const hub = new PubSubHub(fixture.state, {}, { flags: makeMuxRegistry(50) });
  const onSocket = await openUpgradeSocket(
    hub,
    fixture,
    { actorId: onId, deviceId: 'dev-on', accountId: onId },
    [`user:${onId}`]
  );
  await hub.webSocketMessage(
    onSocket.server.ws,
    JSON.stringify({ op: 'sub', topic: `user:${onId}` })
  );
  await publishToHub(hub, `user:${onId}`, {
    type: 'auth.revocation',
    accountId: onId,
    reason: 'session_revoked',
    epoch: 7,
    issuedAtMs: 1_000,
  });
  expect(onSocket.server.frames().at(-1)).toEqual({
    op: 'auth.revoked',
    reason: 'session_revoked',
    epoch: 7,
  });
  expect(onSocket.server.closes).toEqual([
    { code: WS_CLOSE_AUTH_REVOKED, reason: 'auth revoked' },
  ]);
});

test('PubSubHub killed flag overrides env true and disables mux for every socket', async () => {
  const fixture = makeFakeDoState();
  const hub = new PubSubHub(
    fixture.state,
    { FEATURE_FLAG_OVERRIDES: JSON.stringify({ mux_session_ws: true }) },
    { flags: makeMuxRegistry(100, { killed: true }) }
  );

  const opened = await openUpgradeSocket(hub, fixture, ALICE, [
    `user:${ALICE.accountId}`,
  ]);
  expect(opened.status).toBe(101);
  expect(opened.server.frames()[0]).toEqual({
    op: 'grants',
    topics: [`user:${ALICE.accountId}`],
  });

  await hub.webSocketMessage(
    opened.server.ws,
    JSON.stringify({ op: 'sync.q', id: 'q-killed', batch: { queries: [] } })
  );
  expect(opened.server.closes).toEqual([
    { code: 1008, reason: 'mux not enabled' },
  ]);
});
