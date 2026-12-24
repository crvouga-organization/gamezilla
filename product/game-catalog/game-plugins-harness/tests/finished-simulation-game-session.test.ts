import { expect, test } from 'bun:test';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import {
  finishingSimulationExample,
  restoreSharedSimulationAt,
} from '@product/game-session-harness/simulation-fixtures';
import { LIGHT_CYCLES_DUEL_HARNESS_GAME } from '@product/light-cycles-harness/light-cycles-harness-game';
import { PONG_HARNESS_GAME } from '@product/pong-harness/pong-harness-game';
import { openConformanceHarness } from './conformance-world';

// regression: simulation-finished-game-session-needs-turns
test.each([PONG_HARNESS_GAME, LIGHT_CYCLES_DUEL_HARNESS_GAME])(
  '$label reaches a finished game session from its own terminal example',
  async (game) => {
    await using s = await openConformanceHarness();
    await s.apply(establishGameSession, game.shared.id, {});
    await s.apply(
      restoreSharedSimulationAt,
      finishingSimulationExample(game).initialPosition
    );
    const seen = await s.until((world) => gameSessionView(world, 'alice'), {
      pred: (view) => view.current?.status === 'completed',
    });
    expect(seen.current?.status).toBe('completed');
  },
  120_000
);
