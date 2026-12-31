import { expect, test } from 'bun:test';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import {
  createPersonalIndex,
  findGames,
  type PersonalGame,
} from '@product/game-session-client/personal-history';

test('one friendship spans the whole catalog, including games without a clock', () => {
  const shared = new Set<string>(HARNESS_GAMES.map((g) => g.shared.id));
  const games = GAME_DEFINITIONS.map(
    ({ id }, i): PersonalGame => ({
      id,
      game: id,
      at: i,
      people: shared.has(id) ? ['bob'] : [],
      result: i % 2 === 0 ? 'won' : 'lost',
      imported: false,
      timedOut: false,
    })
  );
  const history = createPersonalIndex().replace(games);
  const together = history.together.get('bob');
  expect(history.groups.game.size).toBe(games.length);
  expect(together?.size).toBe(shared.size);
  const opponents = games.filter((game) => game.people.length > 0);
  for (const game of opponents)
    expect(together?.get(game.game)).toMatchObject({
      played: 1,
      won: Number(game.result === 'won'),
      lost: Number(game.result === 'lost'),
    });
  const names = new Map([['bob', 'Bob']]);
  expect(findGames(history, 'Bob lost', names)).toEqual(
    opponents.filter((game) => game.result === 'lost')
  );
  expect(history.groups.people.get('bob')?.played).toBe(shared.size);
});
