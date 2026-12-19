import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { CLIENT_CONFIG_TABLES } from '@libs/app-config-shared-ts/tables';
import { apiRequestAsyncLocalStorage } from '@libs/app-root-shared-ts/request-scope';
import { billingSubscriptions } from '@libs/billing-shared-ts/tables';
import { multiplayerGames } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { rewardRows } from '@libs/permissions-shared-ts/matched-game-allowance';
import { PERMISSIONS_TABLES } from '@libs/permissions-shared-ts/tables';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { RecordSecretStore } from '@pkgs/secret-store-shared-ts/record-secret-store';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  createRewardApp,
  issueRewardTicket,
  recordCompletion,
  verifiedCompletion,
} from '../src/reward-route';
import {
  ACCOUNT_ID,
  SESSION_BEARER,
  withTicketFixture,
} from './room-gateway.fixture';

const ticket = '06729b01-b217-41c1-b61e-c4eba5ccdd46';
const tid = 'transaction1';
const now = Date.parse('2026-12-19T11:30:00Z');

test('only the signed player ticket and transaction authorize a reward', () => {
  const cfg = {
    key: 'example',
    game: '123',
    secret: 'fixture',
    player: 'https://example.org',
  };
  const signature = createHash('md5')
    .update('example123' + ticket + tid + 'fixture')
    .digest('hex');
  const q = new URLSearchParams({
    gameApiKey: cfg.key,
    gameId: cfg.game,
    userId: ticket,
    tid,
    signature,
  });
  expect(verifiedCompletion(q, cfg)).toEqual({ ticket, tid });
  for (const field of ['gameApiKey', 'gameId', 'userId', 'tid', 'signature']) {
    const changed = new URLSearchParams(q);
    changed.set(field, 'other');
    expect(verifiedCompletion(changed, cfg)).toBeNull();
  }
});

test('the last game unlocks one ticket shared across devices and a grant is credited once', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([...PERMISSIONS_TABLES, multiplayerGames])
    );
    const at = new Date(now).toISOString();
    const play = async (i: number) =>
      db.run(sql`INSERT INTO chess_multiplayer_games
      (id,match_id,white_id,black_id,outcome,created_at,updated_at)
      VALUES (${String(i)},${String(i)},'alice','bob','draw',${at},${at})`);
    for (let i = 0; i < 14; i++) await play(i);
    expect(await issueRewardTicket(db, 'alice', now, ticket)).toBeNull();
    await play(14);
    expect(await issueRewardTicket(db, 'alice', now, ticket)).toBe(ticket);
    expect(await issueRewardTicket(db, 'alice', now, 'other')).toBe(ticket);
    expect(await recordCompletion(db, { ticket, tid }, now)).toBe('alice');
    expect(await recordCompletion(db, { ticket, tid }, now)).toBeNull();
    expect(
      await recordCompletion(db, { ticket, tid: 'another' }, now)
    ).toBeNull();
    expect(await issueRewardTicket(db, 'alice', now, 'another')).toBeNull();
    expect(await db.query(rewardRows('alice'))).toEqual([
      { amount: 3, consumed_at: at },
    ]);
    expect(await db.query(rewardRows('bob'))).toEqual([]);
    await play(15);
    await play(16);
    expect(await issueRewardTicket(db, 'alice', now, 'next')).toBeNull();
    await play(17);
    expect(await issueRewardTicket(db, 'alice', now, 'next')).toBe('next');
    expect(await recordCompletion(db, { ticket: 'next', tid }, now)).toBeNull();
    expect(
      await recordCompletion(db, { ticket: 'next', tid: 'next-tid' }, now)
    ).toBe('alice');
    expect(await db.query(rewardRows('alice'))).toHaveLength(2);
    expect(
      await recordCompletion(db, { ticket, tid }, now + 86_400_000)
    ).toBeUndefined();
    expect(
      await recordCompletion(db, { ticket: 'missing', tid }, now)
    ).toBeUndefined();
  } finally {
    await db.disconnect();
  }
});

async function signedCallback(res: Response, secret: string) {
  const body: unknown = await res.json();
  if (
    !body ||
    typeof body !== 'object' ||
    !('url' in body) ||
    typeof body.url !== 'string'
  )
    throw new Error('missing player');
  expect(body.url).not.toContain(secret);
  expect(body.url).not.toContain(ACCOUNT_ID);
  const userId = new URLSearchParams(new URL(body.url).hash.slice(1)).get(
    'ticket'
  );
  if (!userId) throw new Error('missing ticket');
  const signature = createHash('md5')
    .update('public123' + userId + tid + secret)
    .digest('hex');
  return (
    '/rewards/callback?' +
    new URLSearchParams({
      gameApiKey: 'public',
      gameId: '123',
      userId,
      tid,
      signature,
    })
  );
}

test('only an exhausted free session gets a player URL and signed callbacks credit that account once', async () => {
  await withTicketFixture(async ({ store }) => {
    const db = store.sqlClient;
    await reconcileSqliteSchema(
      db,
      registerTables([
        ...CLIENT_CONFIG_TABLES,
        billingSubscriptions,
        ...PERMISSIONS_TABLES,
        multiplayerGames,
      ])
    );
    const at = new Date(store.clock.now()).toISOString();
    const app = createRewardApp();
    const start = () =>
      app.request('/rewards/start', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + SESSION_BEARER },
      });
    const secret = 's'.repeat(36);
    const settings = {
      APPLIXIR_ADS_TXT: 'applixir.com, fixture, DIRECT',
      APPLIXIR_API_KEY: 'public',
      APPLIXIR_GAME_ID: '123',
      APPLIXIR_CALLBACK_SECRET: secret,
      REWARD_PLAYER_URL: 'https://ads.example.org/',
    };
    const secretStore = new RecordSecretStore(settings);
    const invalid = new RecordSecretStore({
      ...settings,
      REWARD_PLAYER_URL: 'https://ads.example.org/?private=1',
    });
    await apiRequestAsyncLocalStorage.run(
      { ...store, secretStore: invalid },
      async () => {
        expect((await app.request('/rewards/ready')).status).toBe(503);
      }
    );
    await apiRequestAsyncLocalStorage.run(store, async () => {
      expect((await app.request('/rewards/ready')).status).toBe(503);
    });
    await apiRequestAsyncLocalStorage.run(
      { ...store, secretStore },
      async () => {
        expect((await app.request('/rewards/ready')).status).toBe(200);
        expect(
          (await app.request('/rewards/start', { method: 'POST' })).status
        ).toBe(403);
        expect((await app.request('/rewards/callback')).status).toBe(403);
        expect((await start()).status).toBe(409);
        for (let i = 0; i < 15; i++)
          await db.run(sql`INSERT INTO chess_multiplayer_games
        (id,match_id,white_id,black_id,outcome,created_at,updated_at)
        VALUES (${String(i)},${String(i)},${ACCOUNT_ID},'bob','draw',${at},${at})`);
        await db.run(sql`INSERT INTO billing_subscriptions(id,account_id,status,current_period_end,confirmed_at,created_at,updated_at)
        VALUES ('sub',${ACCOUNT_ID},'active','2030-01-01T00:00:00Z',${at},${at},${at})`);
        expect((await start()).status).toBe(403);
        await db.run(sql`DELETE FROM billing_subscriptions WHERE id='sub'`);
        const res = await start();
        expect(res.status).toBe(200);
        const callback = await signedCallback(res, secret);
        expect((await app.request(callback)).status).toBe(200);
        expect((await app.request(callback)).status).toBe(200);
        expect(await db.query(rewardRows(ACCOUNT_ID))).toEqual([
          { amount: 3, consumed_at: at },
        ]);
        expect((await start()).status).toBe(409);
      }
    );
  });
});
