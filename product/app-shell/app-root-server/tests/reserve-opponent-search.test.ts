import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { SYNC_PROTOCOL_HEADER } from '@platform/sync-engine-shared/v2';
import { reserveOpponentSearch } from '@product/app-root-server/reserve-opponent-search';
import { preparedOpponentSearchMutation } from '@product/game-matchmaking-shared/prepared-opponent-search';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  openReservation,
  preparation,
} from './reserve-opponent-search-fixture';

const success = { requestId: preparation.requestId, ok: true };

test('a refusal shares the permission decision without private guard context', async () => {
  await using f = await openReservation();
  const decision = {
    allowed: false,
    reason: 'limit_reached',
    limit: 1,
    remaining: 0,
    policyVersion: 'current',
    unlockRef: 'chess:unfinished-multiplayer-games#limit_reached',
  };
  const denied = await f.send(f.request(), {
    authorizeMutation: async () => {
      throw new MutationError(decision.reason, 'Limit reached.', {
        decision,
        hidden: preparation.spaceControl.token,
      });
    },
  });
  expect(denied.status).toBe(200);
  expect(await denied.json()).toEqual({
    requestId: preparation.requestId,
    ok: false,
    code: decision.reason,
    message: 'Limit reached.',
    meta: { decision },
  });
  expect(await f.receipts()).toEqual([]);
});

test('a live prepare commits just the private reservation and checks the current session on each replay', async () => {
  await using f = await openReservation();
  const response = await f.send();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(success);
  const rows = await f.receipts();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    owner_id: f.identity.actorId,
    kind: 'prepare',
  });
  expect(rows[0]?.result).not.toContain(preparation.spaceControl.token);
  expect(JSON.parse(rows[0]?.result ?? 'null')).toMatchObject({
    expiresAtMs: CASE_NOW_MS + 15_000,
  });
  f.clock.advance(14_999);
  expect(await (await f.send()).json()).toEqual(success);
  expect(await f.receipts()).toEqual(rows);
  f.clock.advance(1);
  const expired = await f.send();
  expect(expired.status).toBe(200);
  expect(await expired.json()).toMatchObject({
    ...success,
    ok: false,
    code: 'CHESS_UNAVAILABLE',
  });
  expect(await f.receipts()).toEqual(rows);
  expect(f.authorized).toEqual(
    Array(3).fill({
      name: 'preparedOpponentSearch@v1',
      actor: f.identity.actorId,
      args: preparation,
    })
  );
  expect(new Set(f.scopes).size).toBe(3);
  expect(f.scopes).not.toContain(undefined);
  expect(await f.publicEffects()).toEqual([]);
});

test('invalid input cannot activate a prepared request, run another mutation, or supply an identity', async () => {
  await using f = await openReservation();
  expect(await (await f.send()).json()).toEqual(success);
  const before = await f.receipts();
  for (const body of [
    '{',
    [],
    null,
    { ...preparation, phase: 'activate' },
    { ...preparation, gameId: 'other' },
    { ...preparation, timeControl: undefined },
    { ...preparation, actorId: f.identity.actorId },
    { ...preparation, requestId: 'a\0b' },
    { mutations: [{ name: 'preparedOpponentSearch@v1', args: preparation }] },
  ]) {
    const result = await f.send(f.request(body));
    expect(result.status).toBe(400);
    expect(await result.text()).not.toContain(preparation.spaceControl.token);
  }
  expect(f.authorized).toHaveLength(1);
  expect(await f.receipts()).toEqual(before);
  expect(await f.publicEffects()).toEqual([]);
});

test('device, actor and account must all match the admitted hub identity', async () => {
  await using f = await openReservation();
  for (const mismatch of [
    { deviceId: 'other' },
    { actorId: 'other' },
    { accountId: null },
    { accountId: 'other' },
  ]) {
    const response = await f.send(
      f.request(),
      {},
      { ...f.identity, ...mismatch }
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'auth', reason: 'revoked' });
  }
  expect(f.authorized).toEqual([]);
  expect(await f.receipts()).toEqual([]);
});

test('guest sessions compare the public null account to the admitted identity', async () => {
  await using f = await openReservation(true);
  const result = await f.send();
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual(success);
  expect(f.authorized).toHaveLength(1);
});

test('only an authoritative save request can invoke the private handler', async () => {
  await using f = await openReservation();
  const wrongPath = new Request(
    'https://api.example.test/api/query',
    f.request()
  );
  const read = new Request(f.request().url, { headers: f.request().headers });
  expect((await f.send(wrongPath)).status).toBe(400);
  expect((await f.send(read)).status).toBe(400);
  expect(f.scopes).toEqual([]);
  expect(await f.receipts()).toEqual([]);
});

test('missing authorization and mismatched registry entries fail closed before database work', async () => {
  await using f = await openReservation();
  const { authorizeMutation: _guard, ...missing } = f.settings;
  const absent = await reserveOpponentSearch(missing, f.request(), f.identity);
  expect(absent.status).toBe(500);
  const unknown = await f.send(f.request(), { mutations: {} });
  expect(unknown.status).toBe(500);
  const incorrect = await f.send(f.request(), {
    mutations: {
      [preparedOpponentSearchMutation.name]: {
        ...preparedOpponentSearchMutation,
        name: 'anotherOperation',
      },
    },
  });
  expect(incorrect.status).toBe(500);
  expect(f.scopes).toEqual([]);
  expect(f.authorized).toEqual([]);
  expect(await f.receipts()).toEqual([]);
});

test('a dead bearer proof cannot reuse an earlier live prepare, and protocol errors stay standard', async () => {
  await using f = await openReservation();
  expect(await (await f.send()).json()).toEqual(success);
  f.revoke();
  const expired = await f.send();
  expect(expired.status).toBe(401);
  expect(await expired.json()).toEqual({ error: 'auth', reason: 'expired' });
  const old = f.request();
  old.headers.delete(SYNC_PROTOCOL_HEADER);
  const upgrade = await f.send(old);
  expect(upgrade.status).toBe(401);
  expect(await upgrade.json()).toEqual({
    error: 'auth',
    reason: 'upgrade_required',
  });
  expect(f.authorized).toHaveLength(1);
});

test('the server runs the app guard even on duplicate requests and exposes only the domain error', async () => {
  await using f = await openReservation();
  expect(await (await f.send()).json()).toEqual(success);
  const before = await f.receipts();
  const refused = await f.send(f.request(), {
    authorizeMutation: async () => {
      throw new MutationError('denied', 'Permission denied.', {
        hidden: preparation.spaceControl.token,
      });
    },
  });
  expect(refused.status).toBe(200);
  expect(await refused.json()).toEqual({
    requestId: preparation.requestId,
    ok: false,
    code: 'denied',
    message: 'Permission denied.',
  });
  expect(await f.receipts()).toEqual(before);
});

test('a failed commit cannot return success or leak a server error', async () => {
  await using f = await openReservation();
  const response = await f.send(f.request(), {
    getSql: () => ({
      ...f.db,
      connect: () => f.db.connect(),
      disconnect: () => f.db.disconnect(),
      transaction: (body, mode) =>
        f.db.transaction(async (tx) => {
          await body(tx);
          throw new Error(preparation.spaceControl.token);
        }, mode),
    }),
  });
  expect(response.status).toBe(500);
  expect(await response.text()).not.toContain(preparation.spaceControl.token);
  expect(f.authorized).toHaveLength(1);
  expect(await f.receipts()).toEqual([]);
});

test('a previous game must belong to the verified player and its rematch offer remains open', async () => {
  await using f = await openReservation();
  const next = { ...preparation, timeControl: undefined, gameId: 'previous' };
  await f.db.run(sql`INSERT INTO chess_multiplayer_games
    (id, white_id, black_id, time_control, outcome, rematch_offer_by)
    VALUES (${next.gameId}, ${'another'}, ${'opponent'}, ${preparation.timeControl}, ${'draw'}, ${'opponent'})`);
  const denied = await f.send(f.request(next));
  expect(denied.status).toBe(200);
  expect(await denied.json()).toMatchObject({
    requestId: next.requestId,
    ok: false,
    code: 'CHESS_GAME_UNAVAILABLE',
  });
  expect(await f.receipts()).toEqual([]);
  await f.db.run(sql`UPDATE chess_multiplayer_games SET white_id = ${f.identity.actorId}
    WHERE id = ${next.gameId}`);
  expect(await (await f.send(f.request(next))).json()).toEqual(success);
  expect(
    await f.db.query(sql<{ rematch_offer_by: string }>`
    SELECT rematch_offer_by FROM chess_multiplayer_games WHERE id = ${next.gameId}`)
  ).toEqual([{ rematch_offer_by: 'opponent' }]);
  expect(await f.publicEffects()).toEqual([]);
});

test('a live retry is bound to the original terms and device proof', async () => {
  await using f = await openReservation();
  expect(await (await f.send()).json()).toEqual(success);
  const before = await f.receipts();
  for (const change of [
    { timeControl: 'counter/3+0' },
    { stakes: 'casual' },
    { spaceControl: { ...preparation.spaceControl, token: 'replacement' } },
  ]) {
    const refused = await f.send(f.request({ ...preparation, ...change }));
    expect(refused.status).toBe(200);
    expect(await refused.json()).toMatchObject({
      requestId: preparation.requestId,
      ok: false,
      code: 'CHESS_UNAVAILABLE',
    });
  }
  expect(await f.receipts()).toEqual(before);
  expect(await f.publicEffects()).toEqual([]);
});

test('the standard deleted-account refusal survives the private transport', async () => {
  await using f = await openReservation();
  await f.db.run(sql`INSERT INTO auth_account_devices (id, user_id, device_id)
    VALUES (${'account-device'}, ${f.identity.actorId}, ${f.identity.deviceId})`);
  await f.db.run(sql`UPDATE auth_users SET deleted_at = ${new Date(CASE_NOW_MS).toISOString()}
    WHERE id = ${f.identity.actorId}`);
  const refused = await f.send();
  expect(refused.status).toBe(401);
  expect(await refused.json()).toEqual({
    error: 'auth',
    reason: 'revoked',
    message: 'Sign in again because this account was deleted.',
  });
  expect(f.authorized).toEqual([]);
  expect(await f.receipts()).toEqual([]);
});

test('a serialization retry rechecks the session in a new SQL scope before any second write', async () => {
  await using f = await openReservation();
  let attempts = 0;
  const result = await f.send(f.request(), {
    getSql: () => ({
      ...f.db,
      connect: () => f.db.connect(),
      disconnect: () => f.db.disconnect(),
      transaction: (body, mode) =>
        f.db.transaction(async (tx) => {
          attempts++;
          const value = await body(tx);
          if (attempts === 1) {
            f.revoke();
            throw Object.assign(new Error('serialization failure'), {
              code: '40001',
            });
          }
          return value;
        }, mode),
    }),
  });
  expect(result.status).toBe(401);
  expect(await result.json()).toEqual({ error: 'auth', reason: 'expired' });
  expect(attempts).toBe(2);
  expect(new Set(f.scopes).size).toBe(2);
  expect(f.authorized).toHaveLength(1);
  expect(await f.receipts()).toEqual([]);
  expect(await f.publicEffects()).toEqual([]);
});
