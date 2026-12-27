import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { createFaultRecorder } from '@platform/test-runtime-shared/fault-sites';
import { createRng } from '@platform/test-runtime-shared/rng';
import {
  createRequestTrouble,
  createServerTrouble,
} from '../src/server-trouble';
import { createTurnstile } from '../src/turnstile';

function stubSql(): SqlClient {
  const client: SqlClient = {
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    prepare: () => {
      throw new Error('unused');
    },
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

test('server stops count only executed statements and fire at the armed statement', async () => {
  const faults = createFaultRecorder();
  const server = createServerTrouble({
    faults,
    turnstile: createTurnstile(createRng(3)),
    struck: () => undefined,
    restart: () => Promise.resolve(),
  });
  const inner = stubSql();
  inner.prepare = (query) => ({
    query: () => inner.query(query),
    run: () => inner.run(query),
  });
  inner.runBatch = () => Promise.resolve();
  const db = server.watch(inner);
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
  expect(available()['serverStops']).toEqual(
    [1, 2, 3, 4, 5].map((at) => ({
      args: [at],
      fired: false,
      placement: 'before',
    }))
  );

  const armed = watch();
  server.stopAt(2);
  expect(armed()['serverStops']).toEqual([]);
  const stopped = watch();
  await expect(
    server.during(async () => {
      await prepared.query();
      await db.transaction((tx) => tx.run(sql`SELECT 2`));
    })
  ).rejects.toThrow('the server closed the connection');
  expect(stopped()['serverStops']?.filter((site) => site.fired)).toEqual([
    { args: [2], fired: true, placement: 'before' },
  ]);
  const recovered = watch();
  await server.during(() => prepared.run());
  expect(recovered()['serverStops']).toEqual([
    { args: [1], fired: false, placement: 'before' },
  ]);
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
});
