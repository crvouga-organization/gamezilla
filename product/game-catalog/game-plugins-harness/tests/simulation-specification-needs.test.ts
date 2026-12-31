import { expect, test } from 'bun:test';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { specificationGames } from '@product/game-plugins-harness/shared-specifications';
import { measuredChoice } from './openslo/game-session-choice-measure';
import { present } from './present-value';

// regression: simulation-enrolled-in-turn-only-specifications
const TURN_GAMES = [
  'chess',
  'connect-four',
  'battleship',
  'quoridor',
  'word-tiles',
];

test.each([
  'game-turns',
  'matched-game-results',
  'matched-game-accessibility',
  'matched-game-daily-clock',
  'matched-game-result-notices',
])('the actual %s contract selects genuine turns or clock choices', (stem) => {
  expect(
    specificationGames(`product/play/specs/${stem}.feature`, HARNESS_GAMES).map(
      (game) => game.shared.id
    )
  ).toEqual(TURN_GAMES);
});

test.each([
  'game-session-creation',
  'game-session-invitations',
  'finding-an-opponent-without-a-clock',
  'matched-game-without-turns',
])('Pong remains enrolled in its actual %s obligations', (stem) => {
  expect(
    specificationGames(`product/play/specs/${stem}.feature`, HARNESS_GAMES).map(
      (game) => game.shared.id
    )
  ).toContain('pong');
});

// regression: simulation-enrolled-in-multi-seat-turn-specifications
test.each(['multi-seat-games', 'multi-seat-recovery', 'four-seat-matchmaking'])(
  'the turn-based %s contract never enrolls a multi-rider simulation',
  (stem) => {
    const ids = specificationGames(
      `product/play/specs/${stem}.feature`,
      HARNESS_GAMES
    ).map((game) => game.shared.id);
    expect(ids).toContain('quoridor-hill');
    expect(ids.filter((id) => id.startsWith('light-cycles'))).toEqual([]);
  }
);

test('four-player matching covers Hearts and only tests clocks where offered', () => {
  const tables = specificationGames(
    'product/play/specs/four-seat-matchmaking.feature',
    HARNESS_GAMES
  );
  const timed = specificationGames(
    'product/play/specs/four-seat-clock-choices.feature',
    HARNESS_GAMES
  );
  expect(tables.map((game) => game.shared.id)).toContain('hearts');
  expect(timed.map((game) => game.shared.id)).toContain('quoridor-hill');
  expect(timed.map((game) => game.shared.id)).toEqual(
    tables
      .filter((game) => game.shared.capabilities.matchmaking?.clockChoices)
      .map((game) => game.shared.id)
  );
});

// regression: clockless-games-enrolled-in-matched-game-ready-objective
test('automatic delivery covers every matchmaking game including clockless and multiplayer groups', () => {
  const games = specificationGames(
    'product/play/specs/matched-game-ready.openslo.yaml',
    HARNESS_GAMES
  );
  expect(games.map((game) => game.shared.id)).toEqual(
    HARNESS_GAMES.filter(
      (game) => game.shared.registration.capabilities.matchmaking !== undefined
    ).map((game) => game.shared.id)
  );
});

// regression: clockless-games-measured-by-clock-choice-arrival
test('the choice-arrival objective measures a choice every game it holds offers', () => {
  const games = specificationGames(
    'product/play/specs/game-session-delivery.openslo.yaml',
    HARNESS_GAMES
  );
  expect(games.map((game) => game.shared.id)).toContain('pong');
  for (const game of games) {
    const [first, second] = [0, 1].map((index) => measuredChoice(game, index));
    expect(first).not.toEqual(second);
    for (const choice of [present(first, 'first'), present(second, 'second')]) {
      if (choice.operation !== 'rules') continue;
      const rules = game.shared.registration.rules;
      expect(
        rules.configuration?.apply(rules.initial(), choice.choice)
      ).not.toBeNull();
    }
  }
});
