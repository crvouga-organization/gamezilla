import { expect, test } from 'bun:test';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { bringToFront } from '@product/test-world-harness/observations';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';
import {
  acceptAndStart,
  hostTournament,
  joinTournamentSpace,
  savedTournaments,
} from './tournament-ui';

test('a Connect Four tournament locks Pop Out in paired setup and starts the game with those rules', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const { alice, link } = await hostTournament(s, 'connect-four');
  await alice.get('tournament-settings').tap();
  await alice.get('tournament-variant-choice').tap();
  await alice.get('tournament-rules-fixed').tap();
  await alice.get('game-session-option-mode').tap();
  await alice.get('game-session-option-mode-pop-out').tap();
  await alice.get('tournament-create').tap();
  await alice.get('tournament-registration').expect.visible();
  const entry = present(
    (await savedTournaments(s))[0],
    'Connect Four tournament'
  );
  expect(entry.options).toContain('pop-out');

  const bob = await joinTournamentSpace(s, 'bob', link);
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
  await alice.get('game-session-option-mode').expect.hidden();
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
  await acceptAndStart(s);
  expect((await s.read(gameSessionView, 'alice')).current).toMatchObject({
    status: 'active',
    tournamentId: entry.id,
    fen,
  });
}, 120_000);
