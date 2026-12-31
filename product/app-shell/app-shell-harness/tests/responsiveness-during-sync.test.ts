import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql, { bulk } from '@platform/sql-shared/sql';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';
import type { Driver } from '@platform/ui-testing-shared/driver';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { PONG_BOARD, pongScoreboard } from '@product/pong-harness/pong-view';
import {
  openSpacesTab,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import {
  partition,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import {
  actorLocalSql,
  deviceMemberIdOf,
} from '@product/test-world-harness/identity';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openHarness } from './open-app-harness';

const actor = 'alice';
const QUERY_PATH = '/api/query';
const REQUESTS = 500;
const REFRESH_MS = 1000 / 60;
const FRAME_MS = Math.ceil(REFRESH_MS);

async function incomingRequests(s: OpenHarness) {
  const harness = await s.read((world) => world.harness);
  const member = present(
    await s.read(deviceMemberIdOf, actor),
    'signed-in player'
  );
  const local = present(await s.read(actorLocalSql, actor), 'device database');
  const created = new Date(harness.clock.now()).toISOString();
  const rows = Array.from({ length: REQUESTS }, () => ({
    id: harness.server.createId(),
    sender: harness.server.createId(),
  }));
  const { sqlClient } = harness.serverSql;
  await sqlClient.run(sql`
    INSERT INTO friends_requests
      (id, from_user_id, to_user_id, status, created_at, updated_at)
    VALUES ${bulk(rows.map((row) => [row.id, row.sender, member, 'pending', created, created]))}
  `);
  await notifyChannels({
    pubsub: null,
    sql: harness.serverSql.sqlClient,
    topics: [`user:${member}`],
    tables: ['friends_requests'],
    now: harness.clock.now,
  });
  const received = async () => {
    const [row] = await local.query(sql<{ total: number }>`
      SELECT COUNT(*) AS total FROM friends_requests
      WHERE to_user_id = ${member} AND status = 'pending'
    `);
    return present(row, 'incoming request count').total;
  };
  const reply = harness.net.holdHttp(actor, QUERY_PATH);
  reply.acceptWithoutAnswer();
  return {
    harness,
    member,
    received,
    async waitForQuery() {
      await s.until(() => reply.requestsStarted() > 0, {
        maxMs: 5000,
        stepMs: 5,
      });
      expect(await received()).toBe(0);
    },
    deliver() {
      harness.setDeviceDataDelay(actor, 30);
      harness.net.releaseHttp(actor, QUERY_PATH);
    },
    [Symbol.dispose]() {
      harness.net.releaseHttp(actor, QUERY_PATH);
      harness.setDeviceDataDelay(actor, 0);
    },
  };
}

async function steer(s: OpenHarness, ui: Driver, direction: -1 | 1) {
  const ball = ui.get(`${PONG_BOARD}-ball`);
  const paddle = ui.get(`${PONG_BOARD}-first-paddle`);
  const ballX = async () =>
    Number(present(await ball.attribute('data-ball-x'), 'ball x'));
  const paddleY = async () =>
    Number(present(await paddle.attribute('y'), 'paddle y'));
  const clock = await s.read((world) => world.harness.clock);
  let x = await ballX();
  const y = await paddleY();
  const pressed = clock.now();
  await ui
    .get(`${PONG_BOARD}-white-control`)
    .input(direction < 0 ? '100' : '900');
  const travel: number[] = [];
  for (let frame = 0; frame < 4; frame++) {
    await s.advanceTime(REFRESH_MS);
    if (frame === 0) {
      expect(((await paddleY()) - y) * direction).toBeGreaterThan(0);
      expect(clock.now() - pressed).toBeLessThanOrEqual(FRAME_MS);
    }
    const next = await ballX();
    travel.push(Math.abs(next - x));
    x = next;
  }
  return travel;
}

test('a Pong rally keeps its pace and answers reversals on the next frame during a full friend request sync', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  await s.apply(pickGame, actor, 'pong');
  await s.apply(openGameChoice, actor, 'vs-bot');
  const ui = await s.read(actorUi, actor);
  await ui.get('game-session-start').tap();
  await s.until(pongScoreboard, {
    maxMs: 5000,
    stepMs: 25,
    pred: (board) => board.stage === 'playing',
  });
  const baseline = await steer(s, ui, -1);
  const pace =
    baseline.reduce((sum, distance) => sum + distance, 0) / baseline.length;
  expect(pace).toBeGreaterThan(0);

  using batch = await incomingRequests(s);
  const client = await batch.harness.spawnClient(actor);
  const engine = present(
    client.syncEnginePool.peekReady(
      client.env.resolveDatabaseName({ userId: batch.member })
    ),
    'active sync engine'
  );
  let refreshed = false;
  const refresh = engine.refreshQueries().then(() => {
    refreshed = true;
  });
  await batch.waitForQuery();
  const waiting = await steer(s, ui, 1);
  expect(await batch.received()).toBe(0);
  batch.deliver();
  const merging = await steer(s, ui, -1);
  const returning = await steer(s, ui, 1);
  const stillMerging = await steer(s, ui, -1);
  expect(await batch.received()).toBeGreaterThan(0);
  await s.until(() => refreshed, { maxMs: 1000, stepMs: FRAME_MS });
  await refresh;
  expect(await batch.received()).toBe(REQUESTS);

  for (const distance of [
    ...waiting,
    ...merging,
    ...returning,
    ...stillMerging,
  ]) {
    expect(Math.abs(distance - pace) / pace).toBeLessThanOrEqual(0.5);
  }
}, 60_000);

test('search opens and shows each edit while reconnecting and merging friend requests', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 2 });
  await s.apply(signInWithGoogle, actor);
  await s.apply(openSpacesTab, actor);
  const ui = await s.read(actorUi, actor);
  const field = ui.get(Handles.searchInput);
  const result = ui.get('game-found-pong');
  await ui.get(Handles.tabSearch).tap();
  await field.expect.visible();
  await s.apply(openSpacesTab, actor);
  await s.apply(partition, actor);
  using batch = await incomingRequests(s);
  await s.apply(restoreActorConnection, actor);
  await batch.waitForQuery();

  const session = await s.read((world) => world.session);
  const nextFrame = async (since: number) => {
    await session.advanceTime(REFRESH_MS);
    expect(batch.harness.clock.now() - since).toBeLessThanOrEqual(FRAME_MS);
  };
  const opened = batch.harness.clock.now();
  await ui.get(Handles.tabSearch).tap();
  await nextFrame(opened);
  expect(await field.isVisible()).toBe(true);
  let query = '';
  for (const char of 'pongx') {
    if (char === 'n') {
      expect(await batch.received()).toBe(0);
      batch.deliver();
    }
    const pressed = batch.harness.clock.now();
    await field.input(char);
    query += char;
    await nextFrame(pressed);
    expect(await field.text()).toBe(query);
    expect(await result.isVisible()).toBe(
      ['po', 'pon', 'pong'].includes(query)
    );
  }
  expect(await batch.received()).toBeGreaterThan(0);
  await s.advanceTime(500);
  expect(await batch.received()).toBe(REQUESTS);
  expect(await field.text()).toBe('pongx');
  expect(await result.isVisible()).toBe(false);
}, 60_000);
