import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { openSpacesTab } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import {
  refreshActorQueries,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import {
  loseActivationReply,
  MUTATIONS,
  observePhone,
  QUICK,
} from './online-search-admission-helpers';
import { fresh, online, searchOf, tap } from './quick-match-helpers';

test('reconnecting on the same screen hides the interrupted search while it is being stopped', async () => {
  await using s = await fresh();
  using phone = await observePhone(s);
  const previous = await loseActivationReply(s, phone);
  const ui = await s.read(actorUi, 'alice');
  const net = await s.read((world) => world.harness.net);
  const recovery = net.holdHttp('alice', MUTATIONS, { admitted: true });
  try {
    await s.apply(restoreActorConnection, 'alice');
    await s.until(() => recovery.requestsStarted() > 0, { maxMs: 4000 });
    await s.apply(refreshActorQueries, 'alice');
    await s.until(searchOf, {
      maxMs: 4000,
      pred: (row) =>
        row?.standing === 'waiting' && row.search_id === previous.search_id,
    });
    await ui.get('multiplayer-stopping').expect.visible();
    await ui.get('multiplayer-waiting').expect.hidden();
    await ui.get('multiplayer-cancel-search').expect.hidden();
    await ui.get('multiplayer-find').expect.hidden();
  } finally {
    net.releaseHttp('alice', MUTATIONS);
  }
  await s.until(searchOf, {
    maxMs: 4000,
    pred: (row) =>
      row?.standing === 'ended' && row.search_id === previous.search_id,
  });
  await ui.get('multiplayer-stopping').expect.hidden();
  await ui.get('multiplayer-find').expect.visible();
  expect(phone.stops).toEqual([
    { searchId: previous.search_id, pendingFind: phone.starts[0]?.requestId },
  ]);
  expect(phone.starts).toHaveLength(2);
}, 120_000);

test.each(['chess', 'connect-four'] as const)(
  'selecting %s while cancelling an interrupted search keeps the new terms',
  async (game) => {
    await using s = await fresh();
    using phone = await observePhone(s);
    const previous = await loseActivationReply(s, phone);
    await s.apply(tap, Handles.navBack);
    await s.apply(openSpacesTab, 'alice');
    const net = await s.read((world) => world.harness.net);
    const recovery = net.holdHttp('alice', MUTATIONS, { admitted: true });
    const ui = await s.read(actorUi, 'alice');
    try {
      await s.apply(restoreActorConnection, 'alice');
      await s.until(() => recovery.requestsStarted() > 0, { maxMs: 4000 });
      await online(s);
      await s.apply(tap, 'match-settings-connect-four');
      await s.apply(refreshActorQueries, 'alice');
      await s.until(searchOf, {
        maxMs: 4000,
        pred: (row) =>
          row?.standing === 'waiting' && row.search_id === previous.search_id,
      });
      await s.apply(openSpacesTab, 'alice');
      await online(s);
      await s.apply(tap, `browse-game-${game}`);
      await s.advanceTime(900);
      await ui.get('multiplayer-search-description').expect.hidden();
      await ui.get('multiplayer-find').expect.hidden();
      await ui.get('multiplayer-stopping').expect.visible();
    } finally {
      net.releaseHttp('alice', MUTATIONS);
    }
    const next = await s.until(searchOf, {
      maxMs: 4000,
      pred: (row) =>
        row?.standing === 'waiting' && row.search_id !== previous.search_id,
    });
    expect(next).toMatchObject({
      time_control: game === 'connect-four' ? QUICK : '5+0',
      stakes: 'casual',
    });
    await ui.get('multiplayer-stopping').expect.hidden();
    await ui.get('multiplayer-waiting').expect.visible();
    expect(phone.stops).toEqual([
      { searchId: previous.search_id, pendingFind: phone.starts[0]?.requestId },
    ]);
    expect(phone.starts).toHaveLength(4);
  },
  120_000
);
