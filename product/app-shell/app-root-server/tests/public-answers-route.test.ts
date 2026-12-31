import { expect, test } from 'bun:test';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import {
  decodePublicAnswer,
  publicAnswerPath,
} from '@platform/sync-engine-results-shared/public-answers';
import type { ReleasedQuestion } from '@platform/sync-engine-results-shared/released-answers';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { createPublicAnswersApp } from '@product/app-root-server/public-answers-route';
import type { EdgeCache } from '@product/app-root-shared/server-env';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import type { AuthContext } from '@product/auth-shared/types';
import { Hono } from 'hono';
import * as z from 'zod';

const packs = defineQuery({
  hydrates: ['packs'],
  name: 'packs',
  params: z.object({ game: z.string() }).strict(),
  async run(ctx, { game }) {
    return {
      packs: await ctx.db.query(
        sql`SELECT id FROM packs WHERE game = ${game} ORDER BY id`
      ),
    };
  },
});

const QUESTION: ReleasedQuestion = {
  name: 'packs',
  params: { game: 'pile' },
};

function rememberingCache() {
  const kept = new Map<string, Response>();
  const cache: EdgeCache = {
    match: async (url) => kept.get(url)?.clone(),
    put: async (url, response) => {
      kept.set(url, response);
    },
  };
  return { cache, kept };
}

async function openServer(edgeCache?: EdgeCache) {
  const sqlClient = SqlClientImplBunSqlite.open(':memory:');
  await sqlClient.run(sql`CREATE TABLE packs (id TEXT, game TEXT)`);
  const publish = (id: string, game = 'pile') =>
    sqlClient.run(sql`INSERT INTO packs (id, game) VALUES (${id}, ${game})`);
  let opened = 0;
  const app = new Hono<ApiHonoEnv<AuthContext>>().route(
    '/api',
    createPublicAnswersApp({
      questions: [QUESTION],
      registry: { packs },
      now: () => 0,
      edgeCache,
      database: async (c, next) => {
        opened += 1;
        c.set('sqlClient', sqlClient);
        await next();
      },
    })
  );
  const ask = (path: string) => app.request(`https://api.test${path}`);
  return { ask, publish, opened: () => opened };
}

const idsIn = async (response: Response) =>
  decodePublicAnswer(await response.text()).tables['packs']?.map(
    ({ id }) => id
  );

// regression: new-community-puzzles-stayed-hidden-from-guests-for-minutes
test('anyone gets the rows with a fingerprint, without saying who they are', async () => {
  const server = await openServer();
  await server.publish('pack-1');
  await server.publish('pack-2', 'other-game');

  const response = await server.ask(publicAnswerPath(QUESTION));

  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('public, max-age=10');
  expect(decodePublicAnswer(await response.text())).toEqual({
    hash: hashQueryTables({ packs: [{ id: 'pack-1' }] }),
    tables: { packs: [{ id: 'pack-1' }] },
  });
});

test('a place asks the database once and repeats that answer', async () => {
  const { cache, kept } = rememberingCache();
  const server = await openServer(cache);
  await server.publish('pack-1');
  await server.ask(publicAnswerPath(QUESTION));
  await server.publish('pack-2');

  const again = await server.ask(publicAnswerPath(QUESTION));

  expect(await idsIn(again)).toEqual(['pack-1']);
  again.headers.set('Access-Control-Allow-Origin', 'https://site.test');
  expect(server.opened()).toBe(1);

  kept.clear();

  expect(await idsIn(await server.ask(publicAnswerPath(QUESTION)))).toEqual([
    'pack-1',
    'pack-2',
  ]);
});

test('extra words in the address do not reach the database again', async () => {
  const { cache } = rememberingCache();
  const server = await openServer(cache);

  for (const extra of ['', '&t=1', '&t=2'])
    expect(
      (await server.ask(`${publicAnswerPath(QUESTION)}${extra}`)).status
    ).toBe(200);

  expect(server.opened()).toBe(1);
});

test('any other question is refused before the database is opened', async () => {
  const server = await openServer();
  const other = publicAnswerPath({
    name: 'packs',
    params: { game: 'other-game' },
  });

  for (const path of [other, '/api/answers', '/api/answers?ask=packs'])
    expect((await server.ask(path)).status).toBe(404);

  expect(server.opened()).toBe(0);
});

test('a failed answer is never kept', async () => {
  const { cache, kept } = rememberingCache();
  const app = new Hono<ApiHonoEnv<AuthContext>>()
    .route(
      '/api',
      createPublicAnswersApp({
        questions: [QUESTION],
        registry: { packs },
        now: () => 0,
        edgeCache: cache,
        database: async () => {
          throw new Error('no database');
        },
      })
    )
    .onError((_error, c) => c.text('failed', 500));

  const response = await app.request(
    `https://api.test${publicAnswerPath(QUESTION)}`
  );

  expect(response.status).toBe(500);
  expect(kept.size).toBe(0);
});
