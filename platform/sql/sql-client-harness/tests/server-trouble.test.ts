import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBetterSqlite } from '@platform/sql-client-sqlite-server/impl-better-sqlite3';
import sql from '@platform/sql-shared/sql';
import { createFaultRecorder } from '@platform/test-runtime-shared/fault-sites';
import { createRng } from '@platform/test-runtime-shared/rng';
import {
  createRequestTrouble,
  createServerTrouble,
  isServerStop,
} from '../src/server-trouble';
import { createTurnstile } from '../src/turnstile';

function stubSql(): SqlClient {
  const client: SqlClient = {
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    prepare: (query) => ({
      query: () => client.query(query),
      run: () => client.run(query),
    }),
    runBatch: () => Promise.resolve(),
    query: () => Promise.resolve([]),
    run: () => Promise.resolve({ changes: 0, lastInsertRowid: 0 }),
    transaction: (work) => work(client),
  };
  return client;
}

test('a stopped request that settles after its flow leaves restarts once and never poisons a later request on the same flow', async () => {
  const turnstile = createTurnstile(createRng(1));
  let struck = 0;
  let restarts = 0;
  const server = createServerTrouble({
    faults: createFaultRecorder(),
    turnstile,
    struck: () => {
      struck += 1;
    },
    restart: () => {
      restarts += 1;
      return Promise.resolve();
    },
  });
  const watched = server.watch(stubSql());
  const gate = Promise.withResolvers<void>();

  server.stopAt(1);
  turnstile.expect('c1');
  await turnstile.start('c1');
  const stoppedRequest = server.during(async () => {
    try {
      await watched.run(sql`SELECT 1`);
      return 'unexpected-ok';
    } catch {
      await gate.promise;
      return 'caught-500';
    }
  });
  await Promise.resolve();
  turnstile.leave('c1');
  gate.resolve();

  await expect(stoppedRequest).rejects.toThrow(
    'the server closed the connection'
  );
  expect(struck).toBe(1);
  expect(restarts).toBe(1);

  turnstile.expect('c1');
  await turnstile.start('c1');
  const nextResult = await server.during(async () => {
    await watched.run(sql`SELECT 2`);
    return 'ok';
  });
  turnstile.leave('c1');

  expect(nextResult).toBe('ok');
  expect(restarts).toBe(1);
});

test('a stopped request blocks further statements in the same call without blocking another concurrent request', async () => {
  const turnstile = createTurnstile(createRng(2));
  let restarts = 0;
  const server = createServerTrouble({
    faults: createFaultRecorder(),
    turnstile,
    struck: () => undefined,
    restart: () => {
      restarts += 1;
      return Promise.resolve();
    },
  });
  const watched = server.watch(stubSql());
  const errors: string[] = [];

  server.stopAt(1);
  const first = server.during(async () => {
    try {
      await watched.run(sql`SELECT 1`);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
    try {
      await watched.run(sql`SELECT 2`);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
    return 'caught';
  });
  const second = server.during(async () => {
    await watched.run(sql`SELECT 3`);
    return 'ok';
  });

  await expect(first).rejects.toThrow('the server closed the connection');
  expect(await second).toBe('ok');
  expect(errors).toEqual(['the server stopped', 'the server has stopped']);
  expect(restarts).toBe(1);
});

test('server stop replays distinguish statement positions from committed transactions', () => {
  expect(isServerStop([2])).toBeTrue();
  expect(isServerStop([2, 'after-commit'])).toBeTrue();
  expect(isServerStop([0, 'after-commit'])).toBeFalse();
  expect(isServerStop([2, 'before-ack'])).toBeFalse();
  expect(isServerStop([2, 'after-commit', 3])).toBeFalse();
});

test('server stops count only executed statements and fire at the armed statement', async () => {
  const faults = createFaultRecorder();
  const server = createServerTrouble({
    faults,
    turnstile: createTurnstile(createRng(3)),
    struck: () => undefined,
    restart: () => Promise.resolve(),
  });
  const db = server.watch(stubSql());
  const watch = () => faults.watch('serverStops');
  const available = watch();
  const prepared = db.prepare(sql<Record<string, unknown>>`SELECT 1`);
  await server.during(() =>
    db.transaction(async (tx) => {
      await tx.query(sql<Record<string, unknown>>`SELECT 2`);
      await tx.run(sql`SELECT 3`);
    })
  );
  await prepared.query();
  await db.runBatch?.([sql`SELECT 4`, sql`SELECT 5`]);
  const statement = (at: number) => ({
    args: [at],
    fired: false,
    placement: 'before' as const,
  });
  expect(available()['serverStops']).toEqual([
    statement(1),
    statement(2),
    {
      args: [1, 'after-commit'],
      phase: 'after-commit',
      fired: false,
      placement: 'before',
    },
    statement(3),
    statement(4),
    statement(5),
  ]);

  const armed = watch();
  server.stopAt(2);
  expect(armed()['serverStops']).toEqual([]);
  const stopped = watch();
  await expect(
    server.during(async () => {
      await db.transaction((tx) => tx.run(sql`SELECT 2`));
      await prepared.query();
    })
  ).rejects.toThrow('the server closed the connection');
  expect(stopped()['serverStops']?.filter((site) => site.fired)).toEqual([
    { args: [2], fired: true, placement: 'before' },
  ]);
  const recovered = watch();
  await server.during(() => prepared.run());
  expect(recovered()['serverStops']).toEqual([statement(1)]);
});

test('a stop after the second commit keeps both writes and cuts off the application before it can answer', async () => {
  const faults = createFaultRecorder();
  const events: string[] = [];
  const server = createServerTrouble({
    faults,
    turnstile: createTurnstile(createRng(4)),
    struck: () => events.push('struck'),
    restart: async () => {
      events.push('restart');
    },
  });
  const db = server.watch(SqlClientImplBetterSqlite.openMemory());
  try {
    await db.run(sql`CREATE TABLE items (id INTEGER PRIMARY KEY)`);
    const finish = faults.watch('serverStops');
    server.stopAt(2, 'after-commit');
    const write = (id: number) =>
      db.transaction((tx) => tx.run(sql`INSERT INTO items VALUES (${id})`));
    await expect(
      server.during(async () => {
        await write(1);
        events.push('first returned');
        await write(2);
        events.push('second returned');
      })
    ).rejects.toThrow('the server closed the connection');
    expect(events).toEqual(['first returned', 'struck', 'restart']);
    expect(server.isExpected()).toBeFalse();
    expect(finish()['serverStops']?.filter(({ fired }) => fired)).toEqual([
      {
        args: [2, 'after-commit'],
        phase: 'after-commit',
        fired: true,
        placement: 'before',
      },
    ]);
    const rows = await server.during(() =>
      db.query(sql<{ id: number }>`SELECT id FROM items ORDER BY id`)
    );
    expect(rows).toEqual([{ id: 1 }, { id: 2 }]);
  } finally {
    await db.disconnect();
  }
});

test('a rejected transaction and a missing commit neither offer nor consume a post-commit stop', async () => {
  const faults = createFaultRecorder();
  const server = createServerTrouble({
    faults,
    turnstile: createTurnstile(createRng(5)),
    struck: () => {
      throw new Error('unexpected stop');
    },
    restart: () => Promise.reject(new Error('unexpected restart')),
  });
  const inner = stubSql();
  inner.transaction = async (work) => {
    await work(inner);
    throw new Error('commit rejected');
  };
  const db = server.watch(inner);
  const finish = faults.watch('serverStops');
  server.stopAt(1, 'after-commit');
  await server.during(() => db.run(sql`SELECT 1`));
  await expect(
    server.during(() => db.transaction((tx) => tx.run(sql`SELECT 2`)))
  ).rejects.toThrow('commit rejected');
  expect(finish()['serverStops']).toEqual([
    { args: [1], fired: false, placement: 'before' },
    { args: [2], fired: false, placement: 'before' },
  ]);
  expect(server.isExpected()).toBeTrue();
  server.calm();
  expect(server.isExpected()).toBeFalse();
});

test('a server error cannot be mistaken for a lost reply and a refusal never sends', async () => {
  const faults = createFaultRecorder();
  let sent = 0;
  let struck = 0;
  const requests = createRequestTrouble({
    action: 'callTrouble',
    faults,
    struck: () => {
      struck++;
    },
    refuse: () => new Response(null, { status: 503 }),
  });
  const broken = () => {
    sent++;
    return Promise.reject(new Error('no reply'));
  };
  const first = faults.watch('callTrouble');
  requests.expect({ kind: 'answer-is-lost', at: 1 });
  await expect(requests.send(broken)).rejects.toThrow('no reply');
  expect(first()['callTrouble']?.map((site) => site.args)).toEqual([
    [{ kind: 'never-arrives', at: 1 }],
    [{ kind: 'refused', at: 1 }],
  ]);
  expect(struck).toBe(0);
  const second = faults.watch('callTrouble');
  requests.expect({ kind: 'refused', at: 1 });
  expect((await requests.send(broken)).status).toBe(503);
  expect(second()['callTrouble']?.filter((site) => site.fired)).toEqual([
    { args: [{ kind: 'refused', at: 1 }], fired: true, placement: 'before' },
  ]);
  expect(struck).toBe(1);
  expect(sent).toBe(1);
  const third = faults.watch('callTrouble');
  requests.expect({ kind: 'answer-is-lost', at: 1 });
  await expect(
    requests.send(async () => {
      sent++;
      return new Response();
    })
  ).rejects.toThrow('the answer was lost');
  expect(third()['callTrouble']?.filter((site) => site.phase)).toEqual([
    {
      args: [{ kind: 'answer-is-lost', at: 1 }],
      fired: true,
      placement: 'before',
      phase: 'before-ack',
    },
  ]);
  expect(sent).toBe(2);
  expect(struck).toBe(2);
});
