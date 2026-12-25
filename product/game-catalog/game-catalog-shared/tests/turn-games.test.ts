import { expect, test } from 'bun:test';
import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';
import { PLAYABLE_GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';

test('every playable game is found by its own id and by its own opening position', () => {
  const ids = PLAYABLE_GAME_DEFINITIONS.map(
    ({ registration }) => registration.rules.id
  );
  expect(ids.length).toBeGreaterThan(1);
  expect(TURN_GAMES.games.map((game) => game.rules.id)).toEqual(ids);
  for (const id of ids) {
    const rules = TURN_GAMES.byId(id);
    expect(rules.id).toBe(id);
    expect(TURN_GAMES.forPosition(rules.initial()).id).toBe(id);
  }
});
