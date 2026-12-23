// @io-wall-ok random
import { expect, test } from 'bun:test';
import { generateKeyPairSync, sign } from 'node:crypto';
import { CLIENT_CONFIG_TABLES } from '@libs/app-config-shared-ts/tables';
import { apiRequestAsyncLocalStorage } from '@libs/app-root-shared-ts/request-scope';
import { multiplayerGames } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { rewardRows } from '@libs/permissions-shared-ts/matched-game-allowance';
import { PERMISSIONS_TABLES } from '@libs/permissions-shared-ts/tables';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { RecordSecretStore } from '@pkgs/secret-store-shared-ts/record-secret-store';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { verifiedCompletion } from '../src/admob';
import {
  createRewardApp,
  issueRewardTicket,
  recordCompletion,
} from '../src/reward-route';
import { billingSubscriptionsFixture as billingSubscriptions } from './reward-billing.fixture';
import {
  ACCOUNT_ID,
  SESSION_BEARER,
  withTicketFixture,
} from './room-gateway.fixture';

const ticket = '06729b01-b217-41c1-b61e-c4eba5ccdd46';
const tid = 'transaction1';
const now = Date.parse('2026-12-19T11:30:00Z');

const unit = 'ca-app-pub-1234567890123456/1234567890';
const { publicKey, privateKey } = generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',
});
const pem = publicKey.export({ format: 'pem', type: 'spki' }).toString();
function signedCallback(id: string) {
  const raw =
    'ad_network=123&ad_unit=1234567890&custom_data=' +
    id +
    '&reward_amount=3&reward_item=games&timestamp=123&transaction_id=' +
    tid;
  return (
    raw +
    '&signature=' +
    sign('sha256', Buffer.from(raw), privateKey).toString('base64url') +
    '&key_id=9'
  );
}
test('AdMob requires the configured unit and a valid signature over the exact query', async () => {
  const raw = signedCallback(ticket);
  const check = (query: string) =>
    verifiedCompletion(
      query,
      [unit],
      () =>
        new Promise((resolve) => {
          resolve(new Map([['9', pem]]));
        })
    );
  expect(await check(raw)).toEqual({ ticket, tid });
  for (const value of [
    raw.replace('1234567890', '1234567891'),
    raw.replace(ticket, ticket.toUpperCase()),
    raw.replace(tid, 'another'),
    raw.replace('=games', '=coins'),
    raw + '0',
    'custom_data=' + ticket + '&' + raw,
  ])
    expect(await check(value)).toBeNull();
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
    const deliveries = await Promise.all([
      recordCompletion(db, { ticket, tid }, now),
      recordCompletion(db, { ticket, tid }, now),
    ]);
    expect(deliveries).toHaveLength(2);
    expect(deliveries).toContain('alice');
    expect(deliveries).toContain(null);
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

const settings = {
  ADSENSE_CLIENT_ID: 'ca-pub-1234567890123456',
  ADSENSE_H5_ENABLED: 'true',
  ADMOB_ANDROID_UNIT: unit,
  ADMOB_IOS_UNIT: unit.slice(0, -1) + '1',
};
const secretStore = new RecordSecretStore(settings);

test('only an exhausted free session gets an offer and signed callbacks credit that account once', async () => {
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
    const start = (platform = 'web') =>
      app.request('/rewards/start?platform=' + platform, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + SESSION_BEARER },
      });
    await apiRequestAsyncLocalStorage.run(
      {
        ...store,
        secretStore,
        http: {
          fetch: () => Promise.resolve(new Response(null, { status: 503 })),
        },
      },
      async () => {
        expect((await app.request('/rewards/ready')).status).toBe(503);
      }
    );
    const invalid = new RecordSecretStore({
      ...settings,
      ADMOB_ANDROID_UNIT: 'invalid',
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
      {
        ...store,
        secretStore,
        http: {
          fetch: () =>
            Promise.resolve(Response.json({ keys: [{ keyId: 9, pem }] })),
        },
      },
      async () => {
        await checkMobileOffer({ app, start, db, at });
      }
    );
  });
});

test('a web report belongs to its free account and the first daily offer only', async () => {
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
    const time = store.clock.now();
    const at = new Date(time).toISOString();
    for (let i = 0; i < 15; i++)
      await db.run(sql`INSERT INTO chess_multiplayer_games
 (id,match_id,white_id,black_id,outcome,created_at,updated_at)
 VALUES (${String(i)},${String(i)},${ACCOUNT_ID},'bob','draw',${at},${at})`);
    const app = createRewardApp();
    const claim = (body: string) =>
      app.request('/rewards/web', {
        method: 'POST',
        body,
        headers: { Authorization: 'Bearer ' + SESSION_BEARER },
      });
    await issueRewardTicket(db, 'bob', time, 'other');
    await issueRewardTicket(db, ACCOUNT_ID, time, ticket);
    await apiRequestAsyncLocalStorage.run(
      {
        ...store,
        secretStore: new RecordSecretStore({
          ...settings,
          ADSENSE_H5_ENABLED: 'false',
        }),
      },
      async () => {
        expect((await claim(ticket)).status).toBe(403);
      }
    );
    await apiRequestAsyncLocalStorage.run(
      { ...store, secretStore },
      async () => {
        expect((await claim('other')).status).toBe(403);
        expect((await claim(ticket)).status).toBe(204);
        expect((await claim(ticket)).status).toBe(204);
        expect(await db.query(rewardRows(ACCOUNT_ID))).toEqual([
          { amount: 3, consumed_at: at },
        ]);
        expect(await db.query(rewardRows('bob'))).toEqual([]);
      }
    );
  });
});

async function readTicketOffer(res: Response): Promise<{
  readonly ticket: string;
  readonly placement: unknown;
}> {
  const offer: unknown = await res.json();
  if (
    typeof offer !== 'object' ||
    offer === null ||
    !('placement' in offer) ||
    !('ticket' in offer) ||
    typeof offer.ticket !== 'string'
  ) {
    throw new Error('Expected reward offer payload');
  }
  return { ticket: offer.ticket, placement: offer.placement };
}

async function checkMobileOffer({
  app,
  start,
  db,
  at,
}: {
  app: ReturnType<typeof createRewardApp>;
  start: (platform?: string) => Promise<Response> | Response;
  db: import('@libs/app-root-shared-ts/request-scope').ApiRequestAsyncStore['sqlClient'];
  at: string;
}) {
  expect((await app.request('/rewards/ready')).status).toBe(200);
  expect((await app.request('/rewards/start', { method: 'POST' })).status).toBe(
    403
  );
  expect((await app.request('/rewards/callback')).status).toBe(403);
  expect((await start()).status).toBe(409);
  for (let i = 0; i < 15; i++)
    await db.run(sql`INSERT INTO chess_multiplayer_games
        (id,match_id,white_id,black_id,outcome,created_at,updated_at)
        VALUES (${String(i)},${String(i)},${ACCOUNT_ID},'bob','draw',${at},${at})`);
  await db.run(sql`INSERT INTO billing_subscriptions(id,account_id,status,current_period_end,confirmed_at,created_at,updated_at)
        VALUES ('sub',${ACCOUNT_ID},'active','2030-01-01T00:00:00Z',${at},${at},${at})`);
  expect((await start()).status).toBe(403);
  await db.run(
    sql`DELETE FROM billing_subscriptions WHERE billing_subscriptions.id='sub'`
  );
  const res = await start();
  expect(res.status).toBe(200);
  const offer = await readTicketOffer(res);
  expect(offer.placement).toBe(settings.ADSENSE_CLIENT_ID);
  const mobile: unknown = await (await start('android')).json();
  expect(mobile).toEqual({ ticket: offer.ticket, placement: unit });
  const web = (body: string) =>
    app.request('/rewards/web', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + SESSION_BEARER },
      body,
    });
  expect((await web('wrong')).status).toBe(403);
  const callback = '/rewards/callback?' + signedCallback(offer.ticket);
  expect((await app.request(callback)).status).toBe(200);
  expect((await app.request(callback)).status).toBe(200);
  expect(await db.query(rewardRows(ACCOUNT_ID))).toEqual([
    { amount: 3, consumed_at: at },
  ]);
  expect((await web(offer.ticket)).status).toBe(204);
  expect(await db.query(rewardRows(ACCOUNT_ID))).toHaveLength(1);
  for (let i = 15; i < 18; i++)
    await db.run(sql`INSERT INTO chess_multiplayer_games
(id,match_id,white_id,black_id,outcome,created_at,updated_at)
VALUES (${String(i)},${String(i)},${ACCOUNT_ID},'bob','draw',${at},${at})`);
  expect((await start()).status).toBe(409);
  expect((await start('ios')).status).toBe(200);
}

test('web ad configuration falls back to ADS_ENABLED when ADSENSE_H5_ENABLED is omitted and honors explicit false', async () => {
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
    for (let i = 0; i < 15; i++)
      await db.run(sql`INSERT INTO chess_multiplayer_games
        (id,match_id,white_id,black_id,outcome,created_at,updated_at)
        VALUES (${String(i)},${String(i)},${ACCOUNT_ID},'bob','draw',${at},${at})`);
    const app = createRewardApp();
    const startWeb = () =>
      app.request('/rewards/start?platform=web', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + SESSION_BEARER },
      });

    await apiRequestAsyncLocalStorage.run(
      {
        ...store,
        secretStore: new RecordSecretStore({
          ADSENSE_CLIENT_ID: settings.ADSENSE_CLIENT_ID,
          ADS_ENABLED: 'true',
          ADMOB_ANDROID_UNIT: settings.ADMOB_ANDROID_UNIT,
          ADMOB_IOS_UNIT: settings.ADMOB_IOS_UNIT,
        }),
      },
      async () => {
        const res = await startWeb();
        expect(res.status).toBe(200);
        const webOffer: unknown = await res.json();
        expect(webOffer).toMatchObject({
          placement: settings.ADSENSE_CLIENT_ID,
        });
      }
    );

    await apiRequestAsyncLocalStorage.run(
      {
        ...store,
        secretStore: new RecordSecretStore({
          ADSENSE_CLIENT_ID: settings.ADSENSE_CLIENT_ID,
          ADSENSE_H5_ENABLED: 'false',
          ADS_ENABLED: 'true',
          ADMOB_ANDROID_UNIT: settings.ADMOB_ANDROID_UNIT,
          ADMOB_IOS_UNIT: settings.ADMOB_IOS_UNIT,
        }),
      },
      async () => {
        expect((await startWeb()).status).toBe(503);
      }
    );
  });
});

test('reward ticket issuance and completion run inside sqlClient.transaction', async () => {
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
    for (let i = 0; i < 15; i++)
      await db.run(sql`INSERT INTO chess_multiplayer_games
        (id,match_id,white_id,black_id,outcome,created_at,updated_at)
        VALUES (${String(i)},${String(i)},${ACCOUNT_ID},'bob','draw',${at},${at})`);
    let txCount = 0;
    const trackedDb: typeof db = {
      ...db,
      transaction: (fn, mode) => {
        txCount += 1;
        return db.transaction(fn, mode);
      },
    };
    const app = createRewardApp();
    await apiRequestAsyncLocalStorage.run(
      { ...store, sqlClient: trackedDb, secretStore },
      async () => {
        const startRes = await app.request('/rewards/start?platform=web', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + SESSION_BEARER },
        });
        expect(startRes.status).toBe(200);
        const issuedPayload: unknown = await startRes.json();
        if (
          typeof issuedPayload !== 'object' ||
          issuedPayload === null ||
          !('ticket' in issuedPayload) ||
          typeof issuedPayload.ticket !== 'string'
        ) {
          throw new Error('Expected reward ticket payload');
        }
        const issued = issuedPayload.ticket;
        expect(txCount).toBe(1);

        const webRes = await app.request('/rewards/web', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + SESSION_BEARER },
          body: issued,
        });
        expect(webRes.status).toBe(204);
        expect(txCount).toBe(2);
      }
    );
  });
});
