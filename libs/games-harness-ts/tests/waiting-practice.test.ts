import { expect, test } from 'bun:test';
import {
  answerPractice,
  canPractice,
  PRACTICE_SIDE,
  playPractice,
  practiceHand,
  practiceStanding,
  startPractice,
} from '@libs/game-matchmaking-search-shared-ts/waiting-practice';
import { PLAYABLE_GAME_DEFINITIONS } from '@libs/games-shared-ts/game-plugins';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { present } from './present-value';

const games = createTurnGames(
  PLAYABLE_GAME_DEFINITIONS.map((game) => game.registration)
);
const matched = PLAYABLE_GAME_DEFINITIONS.flatMap((game) => {
  const matchmaking = game.registration.capabilities.matchmaking;
  return matchmaking === undefined
    ? []
    : [
        {
          id: game.registration.rules.id,
          control: `${matchmaking.namespace}${matchmaking.clockChoices ? '5+0' : 'play'}`,
        },
      ];
});

const MOST_PLAYS = 1_500;

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

test('the games that can be practiced while waiting are these', () => {
  const offered = matched
    .filter(({ control }) => canPractice(games, control))
    .map(({ id }) => id);
  expect(offered).toContain('chess');
  expect(offered).toContain('connect-four');
  expect(offered).toContain('hearts');
  expect(offered.some((id) => id.startsWith('quoridor'))).toBe(true);
  expect(offered.some((id) => id.startsWith('word-tiles'))).toBe(true);
  for (const id of ['battleship', 'pong', 'light-cycles'])
    expect(offered.some((game) => game.startsWith(id))).toBe(false);
});

for (const { id, control } of matched) {
  if (!canPractice(games, control)) continue;
  test(`${id}: a practice game begins with the person's turn and can be played on`, () => {
    const random = seeded(7);
    let practice = startPractice(games, control, random);
    expect(practice.turn).toBe(PRACTICE_SIDE);
    expect(practiceStanding(games, practice)).toBe('mine');
    expect(playPractice(games, practice, 'not a move')).toBeNull();
    const dealt = games.turnsForPosition(practice.position)?.hands;
    expect(practiceHand(games, practice) === null).toBe(dealt === undefined);
    for (let plays = 0; plays < 12 && practice.winner === null; plays += 1) {
      const before = practice.position;
      practice = answerPractice(games, practice, random);
      expect(practice.position).not.toBe(before);
      expect(practice.lastAction).not.toBeNull();
    }
  });
}

for (const id of ['connect-four', 'hearts']) {
  test(`${id}: a practice game is played to its end and says how it went`, () => {
    const random = seeded(11);
    const { control } = present(
      matched.find((game) => game.id === id),
      `${id} finds opponents`
    );
    let practice = startPractice(games, control, random);
    let plays = 0;
    while (practice.winner === null && plays < MOST_PLAYS) {
      practice = answerPractice(games, practice, random);
      plays += 1;
    }
    expect(practice.winner).not.toBeNull();
    expect(['won', 'lost', 'drawn']).toContain(
      practiceStanding(games, practice)
    );
    expect(playPractice(games, practice, 'anything')).toBeNull();
  });
}
