import type { MeasureContext } from '@platform/openslo-shared/registry';
import { bindObjectives } from '@platform/openslo-shared/registry';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { pairGameOpponents } from '@product/game-matchmaking-harness/multiplayer-fixtures';
import {
  multiplayerText,
  multiplayerView,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import { requestGameOpponent } from '@product/game-matchmaking-harness/multiplayer-search-ui';
import {
  givenGameSpace,
  openFindingAnOpponent,
} from '@product/game-matchmaking-harness/opponent-seeking';
import { defaultMatchChoice } from '@product/game-matchmaking-shared/match-choice';
import type { HarnessGame } from '@product/game-session-harness/harness-game';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { gamesHeldTo, openConformanceHarness } from '../conformance-world';

async function gameReadyTime(game: HarnessGame, endMs: number) {
  const matchmaking = game.shared.registration.capabilities.matchmaking;
  if (matchmaking === undefined)
    throw new Error(`${game.label} offers no finding an opponent`);
  const choice = defaultMatchChoice(matchmaking);
  const rules = createTurnGames([game.shared.registration]);
  const turns =
    rules.turnsForPosition(rules.forControl(choice).initial()) !== undefined;
  await using s = await openConformanceHarness();
  for (const actor of ['alice', 'bob']) {
    await s.apply(signInWithGoogle, actor);
    await s.apply(givenGameSpace, actor);
    await s.apply(openFindingAnOpponent, actor, game.shared.id);
  }
  await s.apply(requestGameOpponent, 'alice', choice);
  const beganAtMs = await s.read((world) => world.harness.clock.now());
  await s.apply(requestGameOpponent, 'bob', choice);
  await s.apply(pairGameOpponents);
  await s.until(
    async (world) => {
      const first = (await multiplayerView(world, 'alice')).game;
      const second = (await multiplayerView(world, 'bob')).game;
      return (
        first !== null &&
        second !== null &&
        JSON.stringify(first) === JSON.stringify(second) &&
        first.white_id !== first.black_id &&
        first.turn === (turns ? first.white_id : '') &&
        first.revision === 0
      );
    },
    { maxMs: 10_000 }
  );
  for (const actor of ['alice', 'bob']) {
    await s.apply(openFindingAnOpponent, actor, game.shared.id);
    await s.until(
      async (world) =>
        (await multiplayerText(world, actor, 'multiplayer-game')) !== null
    );
  }
  return {
    atMs: endMs,
    value: (await s.read((world) => world.harness.clock.now())) - beganAtMs,
  };
}

async function readyTimes(context: MeasureContext) {
  const samples = [];
  for (const game of gamesHeldTo(
    'product/play/specs/matched-game-ready.openslo.yaml'
  ))
    samples.push(await gameReadyTime(game, context.endMs));
  return { kind: 'samples' as const, samples };
}

bindObjectives({
  spec: 'matched-game-ready',
  measure: { 'matched-game-ready-time': readyTimes },
  nowMs: () => Date.UTC(2026, 9, 2),
});
