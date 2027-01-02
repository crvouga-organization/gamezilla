import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { openAddress } from '@product/app-shell-harness/app-lifecycle';
import { pairGameOpponents } from '@product/game-matchmaking-harness/multiplayer-fixtures';
import { waitingSearchCount } from '@product/game-matchmaking-harness/multiplayer-reads';
import { Handles } from '@product/test-ids-shared/handles';
import {
  partition,
  refreshActorQueries,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { CONNECT_FOUR, startSearch } from './online-search-lease-helpers';
import { cancel, fresh, searchOf, tap, waiting } from './quick-match-helpers';

test('the game menu clears the wait on expiry and opening Find sends no renewal', async () => {
  await using s = await fresh();
  const first = await startSearch(s);
  const path = await s.read((world) =>
    present(world.actors.get('alice'), 'Alice’s space').currentPath()
  );
  await s.apply(
    openAddress,
    'alice',
    `${path.split('?')[0]}?mode=history&game=chess`
  );
  const ui = await s.read(actorUi, 'alice');
  await ui.get('game-history-statistics').expect.visible();
  await s.apply(tap, Handles.navBack);
  const choice = Handles.spaceMode('multiplayer');
  await ui
    .get(choice)
    .expect.text('Searching for an opponent', { exact: false });
  await s.advanceTime(31_000);
  await ui.get(choice).expect.text('Find a match');
  expect(await s.read(searchOf)).toMatchObject({
    search_id: first,
    standing: 'waiting',
  });
  const net = await s.read((world) => world.harness.net);
  const requests = net.holdHttp('alice', '/api/mutations');
  try {
    await s.apply(tap, choice);
    await ui.get('multiplayer-find').expect.visible({ timeoutMs: 4000 });
    await s.advanceTime(11_000);
    expect(requests.requestsStarted()).toBe(0);
    await ui.get('multiplayer-waiting').expect.hidden();
  } finally {
    net.releaseHttp('alice', '/api/mutations');
  }
}, 120_000);

test('a delayed renewal restores the same wait when the newer lease arrives', async () => {
  await using s = await fresh();
  const first = await startSearch(s);
  const ui = await s.read(actorUi, 'alice');
  const net = await s.read((world) => world.harness.net);
  await s.apply(partition, 'alice:events');
  net.holdHttp('alice', '/api/query');
  const renewal = net.holdHttp('alice', '/api/mutations');
  renewal.acceptWithoutAnswer();
  try {
    await s.advanceTime(32_000);
    expect(renewal.requestsStarted()).toBeGreaterThan(0);
    await ui.get('multiplayer-find').expect.visible({ timeoutMs: 4000 });
    await ui.get('multiplayer-waiting').expect.hidden();
    await s.apply(pairGameOpponents, 'alice');
    expect(await s.read(waitingSearchCount)).toBe(1);
  } finally {
    net.releaseHttp('alice', '/api/mutations');
    net.releaseHttp('alice', '/api/query');
    await s.apply(restoreActorConnection, 'alice:events');
  }
  await s.apply(refreshActorQueries, 'alice');
  await ui.get('multiplayer-waiting').expect.visible({ timeoutMs: 4000 });
  expect(await waiting(s, CONNECT_FOUR)).toBe(first);
  await cancel(s, first);
}, 120_000);
