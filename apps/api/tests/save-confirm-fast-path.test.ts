import { afterAll, expect, test } from 'bun:test';
import { LEDGER_QUOTA_ACTIONS } from '@product/permissions-shared/permission-catalog';
import {
  bootSaveFastPathServer,
  COLD_GUEST_DEVICE_ID,
  COLD_GUEST_ID,
  createMeter,
  DEVICE_ARGS,
  GUEST_DEVICE_ID,
  postIdentity,
  SESSION_TOKEN,
  SIGNED_IN_DEVICE_ID,
  SPACE_HOSTED,
  SPACE_NEW_GUEST,
  SPACE_NEW_SIGNED_IN,
  sendSave,
  sendSignedIn,
  startSaveFastPathDb,
} from './save-confirm-fast-path.fixture';

const pg = await startSaveFastPathDb();

afterAll(async () => {
  await pg.stop();
});

test('cold-isolate saves skip blocking client_config materialization and seal ensureProfile on wave 3 without an auth hint', async () => {
  const meter = createMeter();
  const server = await bootSaveFastPathServer(pg.url, meter);
  const coldProfile = await sendSave(server, meter, {
    deviceId: COLD_GUEST_DEVICE_ID,
    mutations: [{ name: 'ensureProfile', args: {} }],
  });
  expect(coldProfile.verdicts).toEqual(['applied']);
  expect(coldProfile.preSaveStatements).toEqual([]);
  expect(coldProfile.saveTxWaves).toBeLessThanOrEqual(3);
  const claims = coldProfile.saveTxStatements.filter((statement) =>
    statement.includes('INSERT INTO sync_engine_mutations_applied')
  );
  expect(claims).toHaveLength(1);
  expect(claims[0]).toContain('RETURNING 1 AS ok');
  expect(claims[0]).toContain('FROM profile');
  expect(claims[0]).toContain('FROM friends_friendships');
  expect(Object.keys(coldProfile.topicPushSeqs)).toContain(
    `user:${COLD_GUEST_ID}`
  );
});

test('first device saves without an identity hint claim once and confirm in three waves', async () => {
  for (const signedIn of [true, false]) {
    const meter = createMeter();
    const server = await bootSaveFastPathServer(pg.url, meter);
    const result = signedIn
      ? await sendSignedIn(server, meter, 'ensureDevice', DEVICE_ARGS)
      : await sendSave(server, meter, {
          deviceId: GUEST_DEVICE_ID,
          mutations: [{ name: 'ensureDevice', args: DEVICE_ARGS }],
        });
    expect(result.verdicts).toEqual(['applied']);
    expect(result.saveTxWaves).toBeLessThanOrEqual(3);
    expect(
      result.saveTxStatements.filter((statement) =>
        statement.includes('INSERT INTO sync_engine_mutations_applied')
      )
    ).toHaveLength(1);
    expect(
      result.saveTxStatements.some((statement) =>
        statement.includes('UPDATE sync_engine_mutations_applied')
      )
    ).toBe(false);
  }
});

async function refreshIdentity(
  server: Awaited<ReturnType<typeof bootSaveFastPathServer>>
) {
  await postIdentity(
    server,
    '/api/identity/refresh',
    {
      'x-anon-id': SIGNED_IN_DEVICE_ID,
      authorization: `Bearer ${SESSION_TOKEN}`,
    },
    { device: {} }
  );
}

function assertStopSpaceCoalesced(saveTxStatements: readonly string[]): void {
  expect(saveTxStatements.filter((s) => s.includes('SAVEPOINT'))).toEqual([]);
  const coalescedWrites = saveTxStatements.filter((s) =>
    s.startsWith('WITH _w0 AS')
  );
  expect(coalescedWrites).toHaveLength(1);
  const stopWrite = coalescedWrites[0] ?? '';
  expect(stopWrite).toContain('UPDATE spaces');
  expect(stopWrite).toContain('UPDATE spaces_open_sessions');
  expect(stopWrite).toContain('INSERT INTO sync_engine_observability_events');
  expect(stopWrite).toContain('INSERT INTO sync_engine_topic_seq');
  expect(stopWrite.match(/UPDATE spaces\b/g)).toHaveLength(1);
  expect(saveTxStatements.length).toBeLessThanOrEqual(3);
}

// regression: storage-answers-quickly-wave1-split-and-extra-tx
// regression: storage-never-lags-mutation-pipeline-and-cron-spans
test('warm-isolate signed-in saves confirm profile, multiplayer commands, and space start/stop in 2 waves', async () => {
  const meter = createMeter();
  const server = await bootSaveFastPathServer(pg.url, meter);
  await refreshIdentity(server);
  for (const [name, args] of [
    ['ensureDevice', DEVICE_ARGS],
    ['ensureProfile', {}],
    [
      'playMultiplayerMove',
      {
        spaceId: SPACE_HOSTED,
        gameId: 'g-fast',
        requestId: 'req-move-1',
        revision: 0,
        uci: 'e2e4',
      },
    ],
    [
      'settleMultiplayerClock',
      {
        spaceId: SPACE_HOSTED,
        gameId: 'g-fast',
        requestId: 'req-settle-1',
      },
    ],
    ['stopSpace', { spaceId: SPACE_HOSTED }],
    ['startSpace', { spaceId: SPACE_NEW_SIGNED_IN }],
  ] as const) {
    const res = await sendSignedIn(server, meter, name, args);
    expect(res.verdicts).toEqual(['applied']);
    expect(res.saveTxWaves).toBeLessThanOrEqual(2);
    if (name === 'playMultiplayerMove') {
      expect(Object.keys(res.topicPushSeqs)).toContain(`room:${SPACE_HOSTED}`);
      expect(res.saveTxStatements.join(' ')).toMatch(
        /INSERT INTO chess_multiplayer_commands[^;]*?VALUES\s*\([^)]+\)\s*RETURNING 1 AS _c/
      );
      const coalesced = res.saveTxStatements.filter((s) =>
        s.startsWith('WITH _b0 AS MATERIALIZED')
      );
      expect(coalesced).toHaveLength(1);
      expect(res.saveTxStatements.length).toBeLessThanOrEqual(3);
      expect(
        res.saveTxStatements.filter((s) => s.includes('SAVEPOINT'))
      ).toEqual([]);
      expect(
        coalesced.some(
          (s) =>
            s.includes('FROM idp_sessions') &&
            s.includes('FROM chess_multiplayer_games') &&
            s.includes('FROM chess_multiplayer_players') &&
            s.includes('FROM chess_multiplayer_device_control') &&
            s.includes('INSERT INTO sync_engine_mutations_applied')
        )
      ).toBe(true);
    }
    if (name === 'stopSpace') assertStopSpaceCoalesced(res.saveTxStatements);
  }
});

test('warm-isolate guest saves confirm space lifecycle in 2 waves, consumeQuota in 3 waves, and [startSpace, ensureProfile] in 4 waves', async () => {
  const meter = createMeter();
  const server = await bootSaveFastPathServer(pg.url, meter);
  await postIdentity(
    server,
    '/api/identity/anon/ensure',
    { 'x-anon-id': GUEST_DEVICE_ID },
    { forceNew: false }
  );
  const cases: readonly (readonly [string, Record<string, unknown>, number])[] =
    [
      ['ensureDevice', DEVICE_ARGS, 2],
      [
        'consumeQuota',
        {
          id: 'quota-fp-1',
          quota: LEDGER_QUOTA_ACTIONS[0],
          idempotencyKey: 'ik-fp-1',
          amount: 1,
        },
        3,
      ],
      ['joinSpace', { spaceId: SPACE_NEW_SIGNED_IN }, 2],
      ['markSpaceJoinAnnounced', { spaceId: SPACE_NEW_SIGNED_IN }, 2],
      ['leaveSpace', { spaceId: SPACE_NEW_SIGNED_IN }, 2],
    ];
  for (const [name, args, maxWaves] of cases) {
    const res = await sendSave(server, meter, {
      deviceId: GUEST_DEVICE_ID,
      mutations: [{ name, args }],
    });
    expect(res.verdicts).toEqual(['applied']);
    expect(res.saveTxWaves).toBeLessThanOrEqual(maxWaves);
  }
  const batch = await sendSave(server, meter, {
    deviceId: GUEST_DEVICE_ID,
    mutations: [
      { name: 'startSpace', args: { spaceId: SPACE_NEW_GUEST } },
      { name: 'ensureProfile', args: {} },
    ],
  });
  expect(batch.verdicts).toEqual(['applied', 'applied']);
  expect(batch.saveTxWaves).toBeLessThanOrEqual(4);
});

test('anon identity route seeds the save auth hint cache so the first guest ensureProfile confirms in 2 pipelined-BEGIN waves with 1 connection', async () => {
  const meter = createMeter();
  const server = await bootSaveFastPathServer(pg.url, meter);

  await postIdentity(
    server,
    '/api/identity/anon/ensure',
    { 'x-anon-id': GUEST_DEVICE_ID },
    { forceNew: false }
  );
  const guestFirstProfile = await sendSave(server, meter, {
    deviceId: GUEST_DEVICE_ID,
    mutations: [{ name: 'ensureProfile', args: {} }],
  });
  expect(guestFirstProfile.verdicts).toEqual(['applied']);
  expect(guestFirstProfile.saveTxWaves).toBeLessThanOrEqual(2);
  expect(guestFirstProfile.saveTxModes).toEqual([
    'serializable-pipelined-begin',
  ]);
  expect(guestFirstProfile.requestedConnections).toEqual([1]);
  expect(
    guestFirstProfile.saveTxStatements.filter((s) =>
      s.includes('FROM client_config')
    )
  ).toEqual([]);
});

test('refresh identity route seeds the save auth hint cache so the first signed-in ensureProfile confirms in 2 pipelined-BEGIN waves without redundant Wave-1 queries', async () => {
  const meter = createMeter();
  const server = await bootSaveFastPathServer(pg.url, meter);

  await refreshIdentity(server);
  const signedInFirstProfile = await sendSignedIn(
    server,
    meter,
    'ensureProfile',
    {}
  );
  expect(signedInFirstProfile.verdicts).toEqual(['applied']);
  expect(signedInFirstProfile.saveTxWaves).toBeLessThanOrEqual(2);
  expect(signedInFirstProfile.saveTxModes).toEqual([
    'serializable-pipelined-begin',
  ]);
  expect(signedInFirstProfile.requestedConnections).toEqual([1]);
  for (const forbidden of [
    'FROM client_config',
    'billing_subscriptions',
    'UPDATE population_users',
  ]) {
    expect(
      signedInFirstProfile.saveTxStatements.filter((s) => s.includes(forbidden))
    ).toEqual([]);
  }
  expect(
    signedInFirstProfile.saveTxStatements.filter((s) =>
      s.includes('FROM idp_sessions')
    )
  ).toHaveLength(1);
});

test('warm real-human signed-in startSpace and lesson saves take two waves, and a seat save one more to learn whom to tell', async () => {
  const meter = createMeter();
  const server = await bootSaveFastPathServer(pg.url, meter);

  await sendSignedIn(server, meter, 'ensureDevice', DEVICE_ARGS);
  await sendSignedIn(server, meter, 'stopSpace', {
    spaceId: SPACE_NEW_SIGNED_IN,
  });

  const started = await sendSignedIn(server, meter, 'startSpace', {
    spaceId: '99999999-9999-4999-8999-999999999999',
  });
  expect(started.verdicts).toEqual(['applied']);
  expect(started.saveTxWaves).toBeLessThanOrEqual(2);
  expect(started.requestedConnections).toEqual([1]);
  expect(
    started.saveTxStatements.filter((s) =>
      s.includes('UPDATE population_users')
    )
  ).toEqual([]);
  expect(
    started.saveTxStatements.filter((s) => s.includes('FROM idp_sessions'))
  ).toHaveLength(1);
  expect(
    started.saveTxStatements.filter((s) => s.includes('billing_subscriptions'))
  ).toHaveLength(1);

  for (const [name, args, wavesAtMost] of [
    ['completeGameLesson', { game: 'chess', lesson: 'opening-1' }, 2],
    ['resetGameLessonProgress', { game: 'chess' }, 2],
    [
      'noteGameSessionSeats',
      {
        spaceId: '99999999-9999-4999-8999-999999999999',
        gameSessionId: 'gs-1',
        people: [],
        underWay: false,
      },
      3,
    ],
  ] as const) {
    const res = await sendSignedIn(server, meter, name, args);
    expect(res.verdicts).toEqual(['applied']);
    expect(res.saveTxWaves).toBeLessThanOrEqual(wavesAtMost);
    expect(
      res.saveTxStatements.filter((s) => s.includes('FROM client_config'))
    ).toEqual([]);
    expect(
      res.saveTxStatements.filter((s) => s.includes('billing_subscriptions'))
    ).toEqual([]);
  }
});
