import { expect, test } from 'bun:test';
import { GAME_CLIENT_DEFINITIONS } from '@product/game-plugins-client/game-plugins.client';
import {
  goBackInGame,
  openSpaceMode,
} from '@product/game-session-harness/game-navigation';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';
import { savedTournaments } from './tournament-ui';

test.each(['chess', 'word-tiles', 'light-cycles'])(
  '%s opens tournaments directly from the space menu and returns there on Back',
  async (game) => {
    await using s = await openConformanceHarness();
    await s.apply(signInWithGoogle, 'alice');
    await s.apply(startSpace, 'alice');
    const ui = await s.read(actorUi, 'alice');
    const tournaments = ui.get(Handles.spaceMode('tournaments'));
    await s.apply(openSpaceMode, 'alice', 'tournaments', game);
    const create = ui.get('tournament-create');
    const format = ui.get('tournament-format');
    const roundRobin = ui.get('tournament-format-round-robin');
    const swiss = ui.get('tournament-format-swiss');
    await create.wait('enabled');
    expect(await roundRobin.attribute('aria-checked')).toBe('true');
    await swiss.tap();
    expect(await format.attribute('data-value')).toBe('swiss');
    expect(await roundRobin.attribute('aria-checked')).toBe('false');
    await create.wait('enabled');

    await s.apply(goBackInGame, 'alice');
    await ui.get(Handles.spaceModes).expect.visible();
    await tournaments.expect.visible();
    await create.expect.hidden();
  },
  120_000
);

// regression: tournament-in-a-space-on-the-device
test('creating the first tournament shares a space that was only on the device', async () => {
  await using s = await openConformanceHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  await s.apply(openSpaceMode, 'alice', 'tournaments', 'chess');
  const ui = await s.read(actorUi, 'alice');
  const create = ui.get('tournament-create');
  await create.wait('enabled');
  await ui.get('tournament-feedback').expect.hidden();
  expect(await s.read(({ harness }) => harness.roomNode.listTopics())).toEqual(
    []
  );

  await create.tap();
  await ui.get('tournament-registration').expect.visible();
  const saved = await savedTournaments(s);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ game: 'chess', first: null, limit: null });
  await ui.get('tournament-feedback').expect.hidden();
}, 120_000);

test.each(['numberlink', 'sokoban'])(
  '%s omits tournaments from its supported modes',
  (id) => {
    const client = present(
      GAME_CLIENT_DEFINITIONS.find((game) => game.id === id),
      id
    );
    const modes = client.modes.map((mode) => mode.id);
    expect(modes).toContain('puzzle-library');
    expect(modes).not.toContain('tournaments');
  }
);
