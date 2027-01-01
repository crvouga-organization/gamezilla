import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import { WITHDRAWAL_PATH } from '@platform/sync-engine-shared/v2';
import {
  givenOpponentSearch,
  pairGameOpponents,
} from '@product/game-matchmaking-harness/multiplayer-fixtures';
import {
  multiplayerView,
  storedMultiplayerSnapshot,
  waitingSearchCount,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import { startSpace } from '@product/spaces-harness/space-actions';
import {
  controlHere,
  deviceControlStatus,
} from '@product/spaces-harness/space-device-control-ui';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import {
  partition,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { observePhone } from './online-search-admission-helpers';
import { holdSearchSocket } from './online-search-socket-helpers';
import {
  cancel,
  fresh,
  online,
  preferRated,
  searchOf,
  shareWithLaptop,
  tap,
  VISIT_MS,
  waiting,
} from './quick-match-helpers';

const QUICK = 'connect-four/5+0';
const PLAY = 'browse-game-connect-four';
const STOP = 'multiplayer-cancel-search';

async function lease(s: OpenHarness, id: string) {
  const db = await s.read((world) => world.harness.serverSql.sqlClient);
  const [row] = await db.query(sql<{ lease_until_ms: number | string | null }>`
    SELECT lease_until_ms FROM chess_opponent_searches
    WHERE search_id = ${id} AND standing = 'waiting' AND deleted_at IS NULL`);
  return Number(present(row?.lease_until_ms, 'confirmed search deadline'));
}

async function expectNoTicket(s: OpenHarness, owner: string) {
  const db = await s.read((world) => world.harness.serverSql.sqlClient);
  const tickets = await db.query(sql<{ id: string }>`
    SELECT id FROM matchmaking_waiting WHERE owner_id = ${owner}`);
  expect(tickets).toEqual([]);
  expect(await s.read(searchOf)).toBeNull();
}

async function loseSocket(s: OpenHarness, socket: { disconnect(): void }) {
  await s.apply(partition, 'alice');
  socket.disconnect();
  await s.advanceTime(1500);
}

async function prepareBob(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(startSpace, 'bob');
  present(await s.read(readSpaceLink, 'bob'), 'Bob’s shared space');
}

async function pairWithBob(s: OpenHarness) {
  await s.apply(givenOpponentSearch, 'bob', QUICK);
  await s.apply(pairGameOpponents, 'alice', true);
}

test('a hub without search reservations carries renewals while HTTP starts and stops the search', async () => {
  await using s = await fresh();
  await online(s);
  using socket = await holdSearchSocket(s, 'renew', 'alice', 'legacy');
  using phone = await observePhone(s);
  await s.apply(tap, PLAY);
  const id = await waiting(s, QUICK);
  const requestId = present(phone.starts[0], 'HTTP preparation').requestId;
  expect(requestId).toBeString();
  expect(phone.starts).toEqual([
    { phase: 'prepare', requestId, timeControl: QUICK },
    { phase: 'activate', requestId, timeControl: QUICK },
  ]);
  expect((await socket.sent('renew', VISIT_MS)).searchId).toBe(id);
  socket.release();
  await socket.verdict('renew');
  await cancel(s, id);
  expect(phone.stops).toEqual([{ searchId: id, pendingFind: undefined }]);
  expect(socket.steps()).toEqual(['renew']);
  expect(await s.read(waitingSearchCount)).toBe(0);
}, 120_000);

test('Back on a live socket ignores a successful late preparation reply', async () => {
  await using s = await fresh();
  await online(s);
  using socket = await holdSearchSocket(s, 'prepare');
  await s.apply(tap, PLAY);
  await socket.sent('prepare');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-waiting').expect.visible();
  await s.apply(tap, Handles.navBack);
  await ui.get('multiplayer-waiting').expect.hidden();
  socket.release();
  await socket.verdict('prepare');
  await s.never(waitingSearchCount, { forMs: VISIT_MS, stepMs: 500 });
  await expectNoTicket(s, socket.ownerId);
  expect(socket.steps()).toEqual(['prepare']);
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);

test('sync.m preparation delivered after disconnect and Back cannot pair or renew', async () => {
  await using s = await fresh();
  await prepareBob(s);
  await preferRated(s);
  await online(s);
  using socket = await holdSearchSocket(s, 'prepare');
  await s.apply(tap, PLAY);
  await socket.sent('prepare');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-waiting').expect.visible();
  expect(await s.read(waitingSearchCount)).toBe(0);
  await loseSocket(s, socket);
  using resumed = await holdSearchSocket(s, 'renew');
  await s.apply(restoreActorConnection, 'alice');
  await ui.get('multiplayer-error').expect.visible();
  await ui.get('multiplayer-find').expect.visible();
  await s.apply(tap, Handles.navBack);
  await ui.get(Handles.gameChoices).expect.visible();
  socket.release();
  await socket.verdict('prepare');
  expect(await s.read(waitingSearchCount)).toBe(0);
  await pairWithBob(s);
  await s.never(waitingSearchCount, {
    forMs: VISIT_MS,
    stepMs: 500,
    pred: (n) => n !== 1,
  });
  await expectNoTicket(s, socket.ownerId);
  expect(resumed.steps()).toEqual([]);
  expect((await s.read(storedMultiplayerSnapshot)).games).toHaveLength(0);
  expect(await s.read(waitingSearchCount)).toBe(1);
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);

test('an activation arriving after an exact Stop on the reconnected socket cannot start a wait', async () => {
  await using s = await fresh();
  await online(s);
  using socket = await holdSearchSocket(s, 'activate');
  const clock = await s.read((world) => world.harness.clock);
  const started = clock.now();
  await s.apply(tap, PLAY);
  const prepared = await socket.verdict('prepare');
  const activation = await socket.sent('activate');
  expect(prepared.requestId).toBeString();
  expect(activation.requestId).toBe(prepared.requestId);
  expect(await s.read(waitingSearchCount)).toBe(0);
  const net = await s.read((world) => world.harness.net);
  const path = `/api${WITHDRAWAL_PATH}`;
  const held = net.holdHttp('alice', path);
  try {
    await s.apply(tap, STOP);
    await s.until(() => held.requestsStarted() > 0, { maxMs: 2000 });
    expect(held.requestsStarted()).toBe(1);
    await loseSocket(s, socket);
  } finally {
    net.releaseHttp('alice', path);
  }
  using resumed = await holdSearchSocket(s, 'activate');
  await s.apply(restoreActorConnection, 'alice');
  const stopped = await resumed.verdict('stop');
  expect(stopped.pendingFind).toBe(activation.requestId);
  expect(stopped.searchId).toBe(
    JSON.stringify([socket.ownerId, activation.requestId])
  );
  expect(stopped.requestId).not.toBe(activation.requestId);
  socket.release();
  await socket.verdict('activate', 'CHESS_UNAVAILABLE');
  expect(clock.now() - started).toBeLessThan(VISIT_MS);
  await s.never(waitingSearchCount, { forMs: VISIT_MS, stepMs: 500 });
  await expectNoTicket(s, socket.ownerId);
  expect(socket.steps()).toEqual(['prepare', 'activate']);
  expect(resumed.steps()).toEqual(['stop']);
  expect((await s.read(storedMultiplayerSnapshot)).games).toHaveLength(0);
}, 120_000);

test('taking control on the laptop blocks the phone’s delayed sync.m activation', async () => {
  await using s = await fresh();
  await shareWithLaptop(s);
  await online(s);
  using phone = await holdSearchSocket(s, 'activate');
  await s.apply(tap, PLAY);
  await phone.sent('activate');
  expect(await s.read(waitingSearchCount)).toBe(0);
  await s.apply(controlHere, 'laptop');
  expect(await s.read(deviceControlStatus, 'alice')).toBe('following');
  phone.release();
  await phone.verdict('activate', 'MULTIPLAYER_DEVICE_CONTROL_CHANGED');
  await s.never(waitingSearchCount, { forMs: VISIT_MS, stepMs: 500 });
  await expectNoTicket(s, phone.ownerId);
  expect((await s.read(storedMultiplayerSnapshot)).games).toHaveLength(0);
}, 120_000);

test('only the laptop can renew the confirmed search after taking control', async () => {
  await using s = await fresh();
  await shareWithLaptop(s);
  await online(s);
  using phone = await holdSearchSocket(s, 'renew');
  using laptop = await holdSearchSocket(s, 'renew', 'laptop');
  await s.apply(tap, PLAY);
  const id = await waiting(s, QUICK);
  const before = await lease(s, id);
  expect((await phone.sent('renew', VISIT_MS)).searchId).toBe(id);
  await s.apply(controlHere, 'laptop');
  expect(await s.read(deviceControlStatus, 'alice')).toBe('following');
  expect((await laptop.sent('renew')).searchId).toBe(id);
  phone.release();
  await phone.verdict('renew', 'MULTIPLAYER_DEVICE_CONTROL_CHANGED');
  expect(await lease(s, id)).toBe(before);
  laptop.release();
  await laptop.verdict('renew');
  expect(await lease(s, id)).toBeGreaterThan(before);
  expect(await waiting(s, QUICK)).toBe(id);
}, 120_000);

test('a confirmed socket search renews and a match formed before Stop survives', async () => {
  await using s = await fresh();
  await prepareBob(s);
  await online(s);
  using socket = await holdSearchSocket(s, 'stop');
  await s.apply(tap, PLAY);
  const id = await waiting(s, QUICK);
  const firstLease = await lease(s, id);
  const prepared = await socket.verdict('prepare');
  expect((await socket.verdict('activate')).requestId).toBe(prepared.requestId);
  expect(id).toBe(JSON.stringify([socket.ownerId, prepared.requestId]));
  await s.advanceTime(31_000);
  expect((await socket.verdict('renew')).searchId).toBe(id);
  const now = await s.read((world) => world.harness.clock.now());
  expect(now).toBeGreaterThan(firstLease);
  expect(await lease(s, id)).toBeGreaterThan(now);
  await s.apply(tap, STOP);
  expect((await socket.sent('stop')).searchId).toBe(id);
  await pairWithBob(s);
  const { games } = await s.read(storedMultiplayerSnapshot);
  expect(games).toHaveLength(1);
  const game = present(games[0], 'paired game');
  expect(game).toMatchObject({ outcome: 'ongoing', time_control: QUICK });
  socket.release();
  await socket.verdict('stop', 'CHESS_NO_SEARCH');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-game').expect.visible({ timeoutMs: VISIT_MS });
  const view = await s.read(multiplayerView, 'alice');
  expect(view.search).toMatchObject({
    search_id: id,
    standing: 'matched',
    match_id: game.match_id,
  });
  expect(view.game).toMatchObject({ id: game.id, outcome: 'ongoing' });
  expect(await s.read(waitingSearchCount)).toBe(0);
  expect((await s.read(storedMultiplayerSnapshot)).games).toMatchObject([
    { id: game.id, outcome: 'ongoing' },
  ]);
}, 120_000);
