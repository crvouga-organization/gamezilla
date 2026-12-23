import { expect, test } from 'bun:test';
import { createRng } from '@pkgs/harness-root-shared-ts/rng';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createServerTrouble } from '../src/server-trouble';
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
