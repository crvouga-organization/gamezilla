import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { mutationExecutorRegistry } from '@platform/sync-engine-results-shared/mutation-executor';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { implementMutation } from '@platform/sync-engine-server/implement-mutation';
import { createOperationWorker } from '@platform/sync-engine-server/operation-worker';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';

const notify = defineMutation({
  name: 'notifyCustomer',
  execution: 'server',
  args: z.object({ to: z.string() }),
  result: z.object({ delivered: z.boolean() }),
});

const AT = '2026-01-01T00:00:00.000Z';

function upload(args: string, id = 'm1') {
  return {
    mutations: [
      {
        id,
        name: 'notifyCustomer',
        args,
        clientId: 'phone',
        seq: 1,
        createdAt: AT,
        originTraceparent: null,
      },
    ],
  };
}

function openHost(db: SqlClient, withExecutor: boolean) {
  const time = createHarnessClock({ startMs: Date.parse(AT) });
  const sent: string[] = [];
  const executors = mutationExecutorRegistry(
    withExecutor
      ? [
          implementMutation(notify, {
            execute: ({ operation }, { to }) =>
              operation.step('send', {
                run: async () => {
                  sent.push(to);
                  return { delivered: true };
                },
                result: z.object({ delivered: z.boolean() }),
              }),
          }),
        ]
      : []
  );
  const accepted: string[] = [];
  let idCounter = 0;
  const createId = () => `id-${String((idCounter += 1))}`;
  const app = createSyncApp({
    resolveAuth: async () => ({
      actorId: 'alice',
      deviceId: 'phone',
      accountId: 'alice',
      isAnon: false,
    }),
    getSql: () => db,
    queries: queryRegistry([]),
    mutations: mutationRegistry([notify]),
    executors,
    onOperationsAccepted: () => {
      accepted.push('accepted');
    },
    now: time.clock.now,
    createId,
  });
  return { app, db, time, sent, accepted, executors, createId };
}

type Host = ReturnType<typeof openHost>;

async function withHost(
  withExecutor: boolean,
  body: (host: Host) => Promise<void>
): Promise<void> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  try {
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    await body(openHost(db, withExecutor));
  } finally {
    await db.disconnect();
  }
}

const jsonObjectSchema = z.record(z.string(), z.unknown());

const queryResponsesSchema = z.array(
  z.object({
    status: z.string(),
    result: z
      .object({
        value: z.object({
          status: z.string(),
          result: z.unknown(),
          reason: z.string().nullable().optional(),
          action: z.unknown().optional(),
        }),
      })
      .optional(),
  })
);

async function post(
  app: ReturnType<typeof createSyncApp>,
  path: string,
  body: unknown
) {
  const res = await app.request(`http://test${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify(body),
  });
  return {
    status: res.status,
    json: jsonObjectSchema.parse(await res.json()),
  };
}

test('startup fails when a server-only mutation has no implementation', async () => {
  await expect(withHost(false, async () => undefined)).rejects.toThrow(
    /Server mutation notifyCustomer has no server implementation/
  );
});

async function drainWorker(host: Host): Promise<void> {
  const worker = createOperationWorker({
    db: host.db,
    mutations: mutationRegistry([notify]),
    executors: host.executors,
    now: host.time.clock.now,
    createId: host.createId,
    timers: host.time.timers,
    workerId: 'w',
  });
  await worker.runDue();
}

async function readOperations(host: Host) {
  const read = await post(host.app, '/query', {
    queries: [
      { name: 'syncEngineOperation', params: { mutationId: 'm1' } },
      { name: 'syncEngineOperation', params: { mutationId: 'missing' } },
    ],
  });
  return queryResponsesSchema.parse(read.json['responses']);
}

test('an upload is acknowledged as accepted, executes later through the worker, and is queryable', async () =>
  withHost(true, async (host) => {
    const uploaded = await post(host.app, '/mutations', upload('{"to":"bob"}'));
    expect(uploaded.status).toBe(200);
    expect(uploaded.json['verdicts']).toEqual([
      { mutationId: 'm1', status: 'applied' },
    ]);
    expect(host.accepted).toEqual(['accepted']);
    expect(host.sent).toEqual([]);
    const again = await post(host.app, '/mutations', upload('{"to":"bob"}'));
    expect(again.json['verdicts']).toEqual([
      { mutationId: 'm1', status: 'applied' },
    ]);
    const conflict = await post(host.app, '/mutations', upload('{"to":"eve"}'));
    expect(conflict.json['verdicts']).toMatchObject([
      { status: 'rejected', code: 'OPERATION_IDENTITY_CONFLICT' },
    ]);
    await drainWorker(host);
    expect(host.sent).toEqual(['bob']);
    const [found, missing] = await readOperations(host);
    expect(found?.status).toBe('ok');
    expect(found?.result?.value).toMatchObject({
      status: 'succeeded',
      result: { delivered: true },
    });
    expect(missing).toEqual({ status: 'denied' });
  }));

function losingFirstCommitAnswer(inner: SqlClient): SqlClient {
  let isLost = false;
  return {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (query) => inner.prepare(query),
    run: (query) => inner.run(query),
    query: (query) => inner.query(query),
    transaction: async (work, mode) => {
      const value = await inner.transaction(work, mode);
      if (isLost) return value;
      isLost = true;
      throw new Error('connection reset after commit');
    },
  };
}

for (const [name, others] of [
  ['on its own', []],
  ['together with another one', [upload('{"to":"eve"}', 'm2').mutations[0]]],
] as const) {
  test(`an upload repeated ${name} after a lost commit answer starts the work that waits`, async () =>
    withHost(true, async ({ db, time, executors, createId }) => {
      const host = {
        ...openHost(losingFirstCommitAnswer(db), true),
        time,
        executors,
        createId,
      };
      const body = {
        mutations: [...upload('{"to":"bob"}').mutations, ...others].flatMap(
          (row, index) =>
            row === undefined ? [] : [{ ...row, seq: index + 1 }]
        ),
      };
      const lost = await host.app.request('http://test/mutations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
        },
        body: JSON.stringify(body),
      });
      expect(lost.status).toBe(500);
      expect(host.accepted).toEqual([]);

      const repeated = await post(host.app, '/mutations', body);
      expect(repeated.json['verdicts']).toEqual(
        body.mutations.map(({ id }) => ({ mutationId: id, status: 'applied' }))
      );
      expect(host.accepted).toEqual(['accepted']);
    }));
}

test('malformed arguments are refused before anything is accepted', async () =>
  withHost(true, async (host) => {
    const uploaded = await post(
      host.app,
      '/mutations',
      upload('{"to":5}', 'bad')
    );
    expect(uploaded.json['verdicts']).toMatchObject([
      { mutationId: 'bad', status: 'rejected', code: 'INVALID_ARGS' },
    ]);
    expect(host.accepted).toEqual([]);
  }));

test('lone UTF-16 surrogates and NUL characters are refused before acceptance, while valid surrogate pairs and literal escapes pass', async () =>
  withHost(true, async (host) => {
    for (const [id, rawArgs] of [
      ['nul', '{"to":"bob\\u0000"}'],
      ['high-surrogate', '{"to":"bob\\ud83d"}'],
      ['low-surrogate', '{"to":"bob\\ude00"}'],
      ['reversed-surrogates', '{"to":"\\ude00\\ud83d"}'],
      ['surrogate-key', '{"to":"bob","k\\ud83d":1}'],
      ['raw-surrogate', `{"to":"bob\ud83d"}`],
    ] as const) {
      const rejected = await post(host.app, '/mutations', upload(rawArgs, id));
      expect(rejected.json['verdicts']).toMatchObject([
        { mutationId: id, status: 'rejected', code: 'INVALID_ARGS' },
      ]);
    }
    expect(host.accepted).toEqual([]);

    for (const [id, rawArgs] of [
      ['escaped-pair', '{"to":"hi \\ud83d\\ude00"}'],
      ['raw-pair', '{"to":"hi 😀"}'],
      ['literal-escape', '{"to":"hi \\\\ud83d"}'],
      ['literal-nul', '{"to":"hi \\\\u0000"}'],
    ] as const) {
      const accepted = await post(host.app, '/mutations', upload(rawArgs, id));
      expect(accepted.json['verdicts']).toEqual([
        { mutationId: id, status: 'applied' },
      ]);
      await drainWorker(host);
    }
    expect(host.sent).toEqual(['hi 😀', 'hi 😀', 'hi \\ud83d', 'hi \\u0000']);
  }));

for (const [name, fields] of Object.entries({
  'missing URL': { result: { delivered: true } },
  'non-string URL': { url: 7, result: { delivered: true } },
  'missing result': { url: 'https://example.test/continue' },
})) {
  test(
    'an action with ' + name + ' cannot settle as a successful ordinary result',
    async () =>
      withHost(true, async (host) => {
        const uploaded = await post(
          host.app,
          '/mutations',
          upload('{"to":"bob"}')
        );
        expect(uploaded.json['verdicts']).toMatchObject([
          { status: 'applied' },
        ]);
        const executors = mutationExecutorRegistry([
          {
            contract: notify,
            execute: async () => ({
              delivered: true,
              requiresAction: true,
              ...fields,
            }),
          },
        ]);
        await drainWorker({ ...host, executors });
        const [found] = await readOperations(host);
        expect(found?.result?.value).toMatchObject({
          status: 'unresolved',
          reason: 'invalid_result',
          result: null,
          action: null,
        });
      })
  );
}
