import { expect, test } from 'bun:test';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { controlIsEnabled } from '@platform/ui-testing-shared/control-is-enabled';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { openGameSessions } from '@product/game-session-harness/game-navigation';
import { readGameSessionSeconds } from '@product/game-session-harness/game-session-clocks';
import { joinGameSessions } from '@product/game-session-harness/game-session-lineup';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import {
  closeSpaceMembers,
  openSpaceMembers,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { bringToFront } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

async function setClock(s: OpenHarness, minutes: string, increment: string) {
  const ui = await s.read(actorUi, 'alice');
  const base = ui.get('friend-custom-minutes');
  const extra = ui.get('friend-custom-increment');
  await base.clear();
  await base.input(minutes);
  await extra.clear();
  await extra.input(increment);
}

async function expectBlocked(s: OpenHarness, field: 'minutes' | 'increment') {
  const ui = await s.read(actorUi, 'alice');
  expect(await ui.snapshotHtml()).toContain(
    field === 'minutes'
      ? 'Enter a whole number from 1 to 180.'
      : 'Enter a whole number from 0 to 60.'
  );
  await ui.get('play-friend-challenge').expect.hidden();
  for (const id of ['game-session-create', 'play-friend-challenge']) {
    if (id === 'play-friend-challenge')
      await s.apply(openSpaceMembers, 'alice');
    const control = ui.get(id);
    await control.expect.visible();
    expect(
      controlIsEnabled(
        await control.attribute('disabled'),
        await control.attribute('aria-disabled')
      )
    ).toBe(false);
  }
  await s.apply(closeSpaceMembers, 'alice');
  expect((await s.read(gameSessionView, 'alice')).current).toBeNull();
  expect((await s.read(gameSessionView, 'bob')).current).toBeNull();
  const bob = await s.read(actorUi, 'bob');
  await bob.get('game-session-black-invitation').expect.hidden();
  await s.read(bringToFront, 'alice');
}

async function checkIncrement(s: OpenHarness) {
  const start = present(
    (await s.read(gameSessionView, 'alice')).current,
    'started game'
  );
  expect(start.remaining.white).toBe(420_000);
  expect(await s.read(readGameSessionSeconds, 'alice', 'black')).toBe(420);
  await s.apply(makeGameSessionMove, 'alice', 'chess', 'e2e4');
  const next = present(
    (await s.read(gameSessionView, 'alice')).current,
    'after e4'
  );
  expect(next.turn).toBe('black');
  const elapsed =
    present(next.turnStartedAt, 'Black’s turn') -
    present(start.turnStartedAt, 'White’s turn');
  expect(next.remaining.white).toBe(420_000 - elapsed + 4_000);
}

test('Chess rejects invalid custom clocks before creating a table or inviting anyone, then starts a direct challenge at 7+4', async () => {
  await using s = await openConformanceHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  await s.apply(openGameSessions, 'alice', 'chess');
  await s.apply(joinGameSessions, 'chess', 'alice', 'bob');
  const bob = await s.read(actorUi, 'bob');
  await bob.get('play-friend-mode').expect.visible();
  await bob.get('play-friend-challenge').expect.hidden();
  await bob.get('game-session-create').expect.hidden();
  await s.read(bringToFront, 'alice');
  const alice = await s.read(actorUi, 'alice');
  const custom = alice.get('friend-time-custom');
  await alice.get('friend-time').tap();
  await custom.expect.text('Custom');
  await custom.tap();
  await setClock(s, '0', '4');
  await expectBlocked(s, 'minutes');
  await setClock(s, '7', '61');
  await expectBlocked(s, 'increment');
  await setClock(s, '7', '4');
  await s.apply(openSpaceMembers, 'alice');
  await alice.get('play-friend-challenge').tap();
  await alice
    .get('game-session-options')
    .expect.text('7 min + 4 sec', { exact: false });
  await s.read(bringToFront, 'bob');
  await bob.get('game-session-black-invitation').expect.visible();
  const invited = await s.read(gameSessionView, 'bob');
  expect(invited.current?.black).toEqual({
    kind: 'invitation',
    person: invited.myId,
  });
  expect(invited.current?.minutes).toBe(7);
  expect(invited.current?.increment).toBe(4);
  await bob.get('game-session-black-accept').tap();
  await bob.get('game-session-ready').tap();
  await s.read(bringToFront, 'alice');
  expect(await alice.get('game-session-ready').isVisible()).toBe(false);
  await alice.get('game-session-start').tap();
  await alice.get('game-session-board').expect.visible();
  const game = (await s.read(gameSessionView, 'alice')).current;
  expect(game?.id).toBe(invited.current?.id);
  expect(game?.status).toBe('active');
  expect(game?.minutes).toBe(7);
  expect(game?.increment).toBe(4);
  await checkIncrement(s);
}, 120_000);

const games = createTurnGames(
  HARNESS_GAMES.map((game) => game.shared.registration)
);

test.each(
  HARNESS_GAMES.filter((game) => game.shared.turnGame !== undefined).map(
    (game) => game.shared.id
  )
)(
  '%s opens a table at 7+4 after switching between custom time and a preset',
  async (gameId) => {
    await using s = await openConformanceHarness();
    await s.apply(signInWithGoogle, 'alice');
    await s.apply(startSpace, 'alice');
    await s.apply(openGameSessions, 'alice', gameId);
    const alice = await s.read(actorUi, 'alice');
    const create = alice.get('game-session-create');
    await alice.get('friend-time').tap();
    await alice.get('friend-time-custom').tap();
    await setClock(s, '0', '4');
    await alice.get('friend-time').tap();
    await alice.get('friend-time-5+0').tap();
    await alice.get('friend-custom-minutes').expect.hidden();
    await alice.get('friend-custom-increment').expect.hidden();
    await create.wait('enabled');
    await alice.get('friend-time').tap();
    await alice.get('friend-time-custom').tap();
    await setClock(s, '7', '4');
    await create.tap();
    const options = alice.get('game-session-options');
    await options.expect.text('7 min + 4 sec', { exact: false });
    const table = (await s.read(gameSessionView, 'alice')).current;
    expect(games.forPosition(present(table, 'custom clock table').fen).id).toBe(
      gameId
    );
    expect(table?.black.kind).toBe('open');

    expect(table?.status).toBe('configuring');
    expect(table?.minutes).toBe(7);
    expect(table?.increment).toBe(4);
    await options.tap();
    await alice.get('game-session-time').expect.text('Timed', { exact: false });
  },
  120_000
);
