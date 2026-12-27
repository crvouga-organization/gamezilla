import { expect, test } from 'bun:test';
import { gameSides } from '@platform/turn-game-shared/game-rules';
import { pressControlWithKeyboard } from '@product/game-matchmaking-harness/multiplayer-keyboard';
import { shownMultiplayerText } from '@product/game-matchmaking-harness/multiplayer-reads';
import {
  givenGameSpace,
  openFindingAnOpponent,
  opponentSearchView,
} from '@product/game-matchmaking-harness/opponent-seeking';
import { isTurnHarnessGame } from '@product/game-session-harness/harness-game';
import { nameEveryoneSeesOf } from '@product/profile-harness/profile-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { actorHtml } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { agreed, command, matched } from './conformance/match-authority-world';
import { CONFORMANCE_GAMES, openConformanceHarness } from './conformance-world';
import { present } from './present-value';

const FOUR_SEAT_GAME = CONFORMANCE_GAMES.filter(isTurnHarnessGame).find(
  (game) =>
    gameSides(game.shared.turnGame.rules).length === 4 &&
    game.shared.turnGame.capabilities.matchmaking !== undefined
);
if (FOUR_SEAT_GAME === undefined)
  throw new Error('No four-seat matching fixture');
const GAME = FOUR_SEAT_GAME;

async function playThrough(
  s: OpenHarness,
  people: readonly string[],
  actions: readonly string[]
) {
  for (const action of actions) {
    const game = await agreed(s, people);
    expect(
      await command(
        s,
        present(people[game.revision % 4], 'people[game.revision % 4]'),
        {
          gameId: game.id,
          revision: game.revision,
          requestId: `feedback-${game.revision}`,
          uci: action,
        }
      )
    ).toBe(true);
  }
}

// regression: multiseat-named-announcement
test('a four-seat listener hears the active person and the actual winner', async () => {
  await using s = await openConformanceHarness();
  const { people } = await matched(s, GAME);
  const listener = present(people[1], 'people[1]');
  const first = present(people[0], 'people[0]');
  const name = await s.read(nameEveryoneSeesOf, first);
  expect(name).toBeTruthy();
  await s.apply(openFindingAnOpponent, listener, GAME.shared.id);
  await s.until(
    (world) =>
      shownMultiplayerText(world, listener, 'multiplayer-announcement'),
    { pred: (text) => text?.includes(`${name}'s turn.`) === true }
  );
  await playThrough(s, people, GAME.fixtures.firstSideVictory);
  const finished = await agreed(s, people);
  expect(finished.outcome).toBe('white');
  await s.until(
    (world) =>
      shownMultiplayerText(world, listener, 'multiplayer-announcement'),
    {
      pred: (text) =>
        text?.includes(`${name} won the multiplayer game.`) === true,
    }
  );
  await s.until(
    (world) =>
      shownMultiplayerText(world, listener, 'multiplayer-new-opponent'),
    { pred: (text) => text?.includes('New players') === true }
  );
}, 180_000);

// regression: multiseat-resign-confirmation
test('four-seat resign confirmation explains the draw that all players receive', async () => {
  await using s = await openConformanceHarness();
  const { people } = await matched(s, GAME);
  await playThrough(s, people, GAME.fixtures.firstSideVictory.slice(0, 4));
  const leaving = present(people[1], 'people[1]');
  await s.apply(openFindingAnOpponent, leaving, GAME.shared.id);
  await s.apply(
    pressControlWithKeyboard,
    leaving,
    GAME.shared.id,
    'multiplayer-resign'
  );
  expect(await s.read(actorHtml, leaving)).toContain(
    'The round will end in a draw for all players.'
  );
  await s.apply(
    pressControlWithKeyboard,
    leaving,
    GAME.shared.id,
    'multiplayer-confirm'
  );
  const finished = await agreed(s, people, (game) => game.outcome === 'draw');
  expect(finished.reason).toBe('participant withdrew');
}, 180_000);

// regression: multiseat-matchmaking-count
// regression: nightly-four-seat-find-help-count
test('a four-seat search states its required group size before and while waiting', async () => {
  await using s = await openConformanceHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(givenGameSpace, 'alice');
  await s.apply(openFindingAnOpponent, 'alice', GAME.shared.id);
  expect(
    await s.read(shownMultiplayerText, 'alice', 'multiplayer-find')
  ).toContain('Find players');
  expect(
    await s.read(shownMultiplayerText, 'alice', 'multiplayer-find-players')
  ).toContain('3 more players');
  await s.apply(
    pressControlWithKeyboard,
    'alice',
    GAME.shared.id,
    'multiplayer-find'
  );
  const queued = await s.until((world) => opponentSearchView(world, 'alice'), {
    pred: (view) => view.search?.standing === 'waiting',
  });
  expect(queued.game).toBeNull();
  const description = await s.read(
    shownMultiplayerText,
    'alice',
    'multiplayer-search-description'
  );
  expect(description).toContain('3 other players');
  expect(description).toContain('4 players including you');
  await s.apply(
    pressControlWithKeyboard,
    'alice',
    GAME.shared.id,
    Handles.navBack
  );
}, 180_000);
