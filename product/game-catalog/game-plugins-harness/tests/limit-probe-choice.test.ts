import { expect, test } from 'bun:test';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { offeredMatchChoices } from '@product/game-matchmaking-shared/match-choice';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { limitProbeChoice } from './dmn/limit-probe-choice';

// regression: clockless-games-sought-at-a-clock-in-unfinished-game-limit
test('the unfinished-game-limit probe seeks every game at a choice it offers', () => {
  const rules = createTurnGames(
    HARNESS_GAMES.map((game) => game.shared.registration)
  );
  const offered = new Set(
    offeredMatchChoices(rules).map((choice) => choice.id)
  );
  for (const game of HARNESS_GAMES) {
    const matchmaking = game.shared.registration.capabilities.matchmaking;
    if (matchmaking !== undefined)
      expect(offered.has(limitProbeChoice(matchmaking))).toBe(true);
  }
});
