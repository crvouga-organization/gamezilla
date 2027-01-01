import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import { parseMutationsBatchBody } from '@platform/sync-engine-server/parse-batch-body';
import { standaloneDeviceControl } from '@product/game-matchmaking-harness/multiplayer-device-control';
import {
  multiplayerView,
  waitingSearchCount,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import { openSpacesTab } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  MUTATIONS,
  serverSearch,
  startedTicketIds,
} from './online-search-admission-helpers';
import { startSearch } from './online-search-lease-helpers';
import { fresh, tap } from './quick-match-helpers';

type Device = 'alice' | 'laptop';
type Search = Awaited<ReturnType<typeof serverSearch>>;
type Controller = Awaited<ReturnType<typeof control>>;
const STOP = 'multiplayer-cancel-search';
const CHESS = { standing: 'waiting', time_control: '3+2', stakes: 'rated' };
const TIMEOUT = 4_000;

const press = scenarioAction({
  name: 'pressSearchControl',
  act: async (world, device: Device, id: string) =>
    (await actorUi(world, device)).get(id).tap(),
});

async function control(world: ProductHarness) {
  const [row] = await world.harness.serverSql.sqlClient.query(
    sql<{
      client_id: string;
      epoch: number;
    }>`SELECT client_id, epoch FROM chess_multiplayer_device_control WHERE deleted_at IS NULL`
  );
  return present(row, 'the device controlling the search');
}

async function clientId(s: OpenHarness, device: Device) {
  const proof = await s.read(standaloneDeviceControl, device);
  return present(proof, 'a standalone control proof').clientId;
}

async function settings(s: OpenHarness, device: Device, game: string) {
  await s.apply(openSpacesTab, device);
  for (const id of [
    Handles.spacesGamesTab,
    'browse-mode-online',
    `match-settings-${game}`,
  ])
    await s.apply(press, device, id);
}

async function sharedSearch(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(signInWithGoogleAsAccount, 'laptop', 'alice');
  const id = await startSearch(s);
  await s.advanceTime(850);
  const phone = await s.read(control);
  expect(phone.client_id).toBe(await clientId(s, 'alice'));
  return { id, phone };
}

async function showLaptopSearch(s: OpenHarness, id: string) {
  await settings(s, 'laptop', 'connect-four');
  const laptop = await s.read(actorUi, 'laptop');
  await laptop.get(STOP).expect.visible({ timeoutMs: TIMEOUT });
  expect((await s.read(multiplayerView, 'laptop')).search).toMatchObject({
    search_id: id,
    standing: 'waiting',
    time_control: 'connect-four/5+0',
    stakes: 'casual',
  });
}

async function replaceSearch(s: OpenHarness, device: Device, id: string) {
  const search = async (world: ProductHarness) =>
    (await multiplayerView(world, device)).search;
  await s.apply(press, device, STOP);
  await s.until(search, {
    maxMs: TIMEOUT,
    pred: (row) => row?.search_id === id && row.standing === 'ended',
  });
  expect((await s.read(serverSearch, id)).ended_at).not.toBeNull();
  expect((await s.read(control)).client_id).toBe(await clientId(s, device));
  await settings(s, device, 'chess');
  for (const command of [
    'multiplayer-clock-select',
    'multiplayer-time-control-3-2',
    'multiplayer-stakes-rated',
    'multiplayer-find',
  ])
    await s.apply(press, device, command);
  const active = await s.until(search, {
    maxMs: TIMEOUT,
    pred: (row) => row?.standing === 'waiting' && row.search_id !== id,
  });
  expect(active).toMatchObject(CHESS);
  const next = present(active, 'the new Chess search').search_id;
  expect(await s.read(startedTicketIds)).toEqual([id, next]);
  return s.read(serverSearch, next);
}

async function expectUninterruptedSearch(
  s: OpenHarness,
  device: Device,
  replacement: Search,
  owner: Controller
) {
  const id = replacement.search_id;
  await s.advanceTime(2_400);
  expect(await s.read(control)).toEqual(owner);
  expect(await s.read(serverSearch, id)).toEqual(replacement);
  await s.apply(openSpacesTab, device === 'alice' ? 'laptop' : 'alice');
  await s.advanceTime(11_000);
  expect((await s.read(serverSearch, id)).lease_until_ms).toBeGreaterThan(
    replacement.lease_until_ms
  );
  await s.advanceTime(20_500);
  const current = await s.read(serverSearch, id);
  expect(current).toMatchObject({ ...CHESS, ended_at: null });
  expect(current.lease_until_ms).toBeGreaterThan(
    await s.read((world) => world.harness.clock.now())
  );
  expect(await s.read(control)).toEqual(owner);
  expect(await s.read(waitingSearchCount)).toBe(1);
  const ui = await s.read(actorUi, device);
  await ui.get('multiplayer-waiting').expect.visible();
  await s.apply(press, device, STOP);
  await s.until(waitingSearchCount, {
    maxMs: TIMEOUT,
    pred: (count) => count === 0,
  });
  expect(await s.read(control)).toEqual(owner);
}

for (const phone of ['stays', 'minimizes']) {
  test(`a delayed confirmed Stop cannot reclaim the laptop's rated Chess search when the phone ${phone}`, async () => {
    await using s = await fresh();
    const first = await sharedSearch(s);
    const net = await s.read((world) => world.harness.net);
    const held = net.holdHttp('alice', MUTATIONS, { admitted: true });
    let replacement: Search;
    let laptop: Controller;
    try {
      await s.apply(tap, STOP);
      await s.until(() => held.requestsStarted() > 0, { maxMs: TIMEOUT });
      if (phone === 'minimizes') await s.apply(openSpacesTab, 'alice');
      await showLaptopSearch(s, first.id);
      replacement = await replaceSearch(s, 'laptop', first.id);
      laptop = await s.read(control);
      expect(laptop).toEqual({
        client_id: await clientId(s, 'laptop'),
        epoch: first.phone.epoch + 1,
      });
    } finally {
      net.releaseHttp('alice', MUTATIONS);
    }
    await expectUninterruptedSearch(s, 'laptop', replacement, laptop);
  }, 120_000);
}

test('a refused Stop cannot take control if its follow-up arrives after replacement', async () => {
  await using s = await fresh();
  const first = await sharedSearch(s);
  await showLaptopSearch(s, first.id);
  const { net, loadBalancer } = await s.read((world) => world.harness);
  const sent: string[] = [];
  loadBalancer.requests.rewrite(
    'laptop',
    'POST',
    MUTATIONS,
    async (request) => {
      const batch = present(
        parseMutationsBatchBody(await request.clone().json()),
        'a mutation batch'
      );
      for (const mutation of batch.mutations) sent.push(mutation.name);
      return request;
    }
  );
  let replacement: Search;
  try {
    const stop = net.holdHttp('laptop', MUTATIONS, { admitted: true });
    await s.apply(press, 'laptop', STOP);
    await s.until(() => stop.requestsStarted() > 0, { maxMs: TIMEOUT });
    net.releaseHttp('laptop', MUTATIONS);
    const takeover = net.holdHttp('laptop', MUTATIONS, { admitted: true });
    await s.until(() => takeover.requestsStarted() > 0, { maxMs: TIMEOUT });
    expect(sent).toEqual(['stopFindingChessOpponent']);
    expect(await s.read(control)).toEqual(first.phone);
    replacement = await replaceSearch(s, 'alice', first.id);
    net.releaseHttp('laptop', MUTATIONS);
    await s.until(() => sent.length > 1, { maxMs: TIMEOUT });
    expect(sent).toEqual([
      'stopFindingChessOpponent',
      'takeControlAndStopOpponentSearch@v1',
    ]);
  } finally {
    net.releaseHttp('laptop', MUTATIONS);
    loadBalancer.requests.rewrite('laptop', 'POST', MUTATIONS, null);
  }
  await expectUninterruptedSearch(s, 'alice', replacement, first.phone);
}, 120_000);
