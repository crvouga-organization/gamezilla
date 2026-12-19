import { expect, test } from 'bun:test';
import { pickGame } from '@libs/game-session-harness-ts/game-navigation';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { TournamentsAttr } from '@libs/game-session-shared-ts/space-tournament';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { joinViaLink, startSpace } from '@libs/spaces-harness-ts/space-actions';
import { readSpaceLink } from '@libs/spaces-harness-ts/spaces-ui-reads';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';

async function savedTournament(s: OpenHarness) {
  const entries = await s.until(
    ({ harness }) => {
      const node = harness.roomNode;
      return node
        .listTopics()
        .flatMap((topic) =>
          TournamentsAttr.from(node.inspect(topic)?.committedState ?? {})
        );
    },
    { pred: (saved) => saved.length > 0 }
  );
  return present(entries[0], 'Connect Four tournament');
}

test('a Connect Four tournament locks Pop Out in paired setup and starts the game with those rules', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const link = present(await s.read(readSpaceLink, 'alice'), 'space link');
  await s.apply(pickGame, 'alice', 'connect-four');
  const alice = await s.read(actorUi, 'alice');
  await alice.get(Handles.gameChoice('tournaments')).tap();
  await alice.get('tournament-rules-fixed').tap();
  await alice.get('game-session-option-mode-pop-out').tap();
  await alice.get('tournament-create').tap();
  await alice.get('tournament-registration').expect.visible();
  const entry = await savedTournament(s);
  expect(entry.options).toContain('pop-out');

  await s.apply(signInWithGoogle, 'bob');
  await s.apply(joinViaLink, 'bob', link);
  const bob = await s.read(actorUi, 'bob');
  await bob.get('tournament-variant').expect.visible();
  await bob.get('tournament-join').tap();
  await bob.get('tournament-leave').expect.visible();
  await s.read(bringToFront, 'alice');
  await alice.get('tournament-start').wait('enabled');
  await alice.get('tournament-start').tap();
  await alice.get('tournament-pairing').tap();
  await alice.get('game-session-options').tap();
  await alice
    .get('game-session-setup-options')
    .expect.text('Pop Out', { exact: false });
  await alice.get('game-session-option-mode-classic').expect.hidden();
  await alice.get('game-session-options-close').tap();

  const game = turnConformanceGameOf({ id: 'connect-four' }, 'fixed rules');
  const rules = game.shared.turnGame.rules;
  const fen = present(
    rules.configuration?.apply(rules.initial(), 'pop-out'),
    'Pop Out starting position'
  );
  await s.read(bringToFront, 'bob');
  await bob.get('game-session-black-invitation').expect.visible();
  expect((await s.read(gameSessionView, 'bob')).current).toMatchObject({
    status: 'configuring',
    tournamentRules: entry.id,
    fen,
  });
  await bob.get('game-session-black-accept').tap();
  await bob.get('game-session-ready').tap();
  await s.read(bringToFront, 'alice');
  await alice.get('game-session-ready').tap();
  await alice.get('game-session-start').tap();
  await alice.get('game-session-board').expect.visible();
  expect((await s.read(gameSessionView, 'alice')).current).toMatchObject({
    status: 'active',
    tournamentId: entry.id,
    fen,
  });
}, 120_000);
