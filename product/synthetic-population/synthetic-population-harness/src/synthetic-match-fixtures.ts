import { givenMultiplayerPosition } from '@product/game-matchmaking-harness/matched-game-fixtures';
import {
  awaitGameMatch,
  givenOpponentSearch,
} from '@product/game-matchmaking-harness/multiplayer-fixtures';
import { defaultMatchChoice } from '@product/game-matchmaking-shared/match-choice';
import type { HarnessGame } from '@product/game-session-harness/harness-game';
import { isTurnHarnessGame } from '@product/game-session-harness/harness-game';
import { playedRulesOf } from '@product/game-session-harness/played-rules';
import { actorUi, pollUntil } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { runScopedUsername } from '@product/test-world-harness/run-scope';
import { configureUsername } from '@product/synthetic-population-behavior-shared/application-actions';
import { setPlaySetup } from './live-synthetic-users';
import {
  givenSyntheticGameSpace,
  openSyntheticGame,
  syntheticGame,
  syntheticGameView,
} from './synthetic-game-actions';

async function preparePosition(
  s: ProductHarness,
  game: HarnessGame,
  gameId: string
) {
  if (!isTurnHarnessGame(game)) return null;
  const victory = game.fixtures.firstSideVictory;
  const fen = playedRulesOf(game).replay(victory, victory.length - 1);
  await Promise.resolve(
    givenMultiplayerPosition.act(s, 'cedar', { gameId, fen })
  );
  return fen;
}

export async function prepareSyntheticMatch(s: ProductHarness, label: string) {
  const game = syntheticGame(label);
  const matched = game.shared.capabilities.matchmaking;
  if (matched === undefined) throw new Error(`${label} offers no matchmaking`);
  await Promise.resolve(signInWithGoogle.act(s, 'bob'));
  await pollUntil(s, async () => (await signedInAccountOf(s, 'bob')) ?? null, {
    maxMs: 20_000,
    description: "Bob's account is ready",
  });
  await configureUsername(await actorUi(s, 'bob'), runScopedUsername(s, 'bob'));
  for (const actor of ['cedar', 'bob']) {
    await Promise.resolve(givenSyntheticGameSpace.act(s, actor, label));
    await Promise.resolve(
      givenOpponentSearch.act(s, actor, defaultMatchChoice(matched))
    );
  }
  await Promise.resolve(awaitGameMatch.act(s, 'cedar', 'bob', true));
  await Promise.resolve(openSyntheticGame.act(s, 'cedar', label));
  const gameId = await pollUntil(
    s,
    async () => (await syntheticGameView(s, 'cedar')).gameId,
    {
      maxMs: 10_000,
      description: 'Cedar sees the assigned multiplayer game',
    }
  );
  const fen = await preparePosition(s, game, gameId);
  setPlaySetup(s, 'Cedar', { persona: { skillLevel: 'strong' } });
  await Promise.resolve(openSyntheticGame.act(s, 'cedar', label));
  await pollUntil(
    s,
    async () => {
      const board = await syntheticGameView(s, 'cedar');
      return board.gameId === gameId &&
        (fen === null || board.position === fen) &&
        board.canMove
        ? true
        : null;
    },
    { maxMs: 15_000, description: 'Cedar sees its assigned game ready to play' }
  );
}
