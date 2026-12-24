import { sendMultiplayerCommand } from '@product/game-matchmaking-harness/multiplayer-commands';
import { multiplayerView } from '@product/game-matchmaking-harness/multiplayer-reads';
import { actorUi, pollUntil, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { bringToFront } from '@product/test-world-harness/observations';
import {
  carryOnSyntheticUsers,
  setPlaySetup,
  syntheticApplication,
} from './live-synthetic-users';
import { movesSeenBy, recordMovesSeen } from './moves-seen';
import { offerRematchTo } from './rematch-actions';
import { cedarUser } from './synthetic-user-fixtures';

const PATIENCE_MS = 25_000;
const TICK_MS = 100;
const PATIENCE_TICKS = PATIENCE_MS / TICK_MS;

export const cedarMovesOnce = scenarioAction({
  name: 'cedarMovesOnce',
  act: async (s) => {
    const cedar = await cedarUser(s);
    const app = await syntheticApplication(s, {
      actor: 'cedar',
      userId: cedar.id,
    });
    try {
      await recordMovesSeen(s);
      const seen = movesSeenBy(s, 'bob').length;
      const end = s.harness.clock.now() + PATIENCE_MS;
      for (
        let tick = 0;
        tick < PATIENCE_TICKS && s.harness.clock.now() < end;
        tick += 1
      ) {
        await bringToFront(s, 'cedar');
        const game = (await multiplayerView(s, 'cedar')).game;
        if (game === null || game.outcome !== 'ongoing') return;
        await app.continueCurrentGame();
        await recordMovesSeen(s);
        if (movesSeenBy(s, 'bob').length > seen) return;
        await s.session.advanceTime(TICK_MS);
        await s.session.waitForIdle();
      }
    } finally {
      app.close();
    }
  },
});

export const bobLeavesGame = scenarioAction({
  name: 'bobLeavesGame',
  act: async (s) => {
    const game = (await multiplayerView(s, 'bob')).game;
    if (game === null || game.outcome !== 'ongoing') return;
    for (const name of ['abortMultiplayer', 'resignMultiplayer'])
      await Promise.resolve(
        sendMultiplayerCommand.act(s, 'bob', {
          name,
          args: { gameId: game.id, requestId: `${name}-${game.id}` },
        })
      );
  },
});

export const rematchOffered = scenarioAction({
  name: 'rematchOffered',
  act: async (s, who: string, accepted: boolean) => {
    if (who === 'Bob') {
      setPlaySetup(s, 'Cedar', {
        persona: { rematchWeight: accepted ? 1 : 0 },
      });
      await Promise.resolve(offerRematchTo.act(s, 'bob'));
      return;
    }
    setPlaySetup(s, 'Cedar', { persona: { rematchWeight: 1 } });
    const bob = await actorUi(s, 'bob');
    await carryOnSyntheticUsers(s, {
      maxMs: PATIENCE_MS,
      only: (member) => member.actor === 'cedar',
      settled: async () => {
        await bringToFront(s, 'bob');
        return bob.get('multiplayer-accept-rematch').isVisible();
      },
    });
    await bringToFront(s, 'bob');
    if (!(await bob.get('multiplayer-accept-rematch').isVisible())) return;
    await bob
      .get(
        accepted ? 'multiplayer-accept-rematch' : 'multiplayer-decline-rematch'
      )
      .tap();
    const own = await signedInAccountOf(s, 'bob');
    await pollUntil(
      s,
      async () => {
        const game = (await multiplayerView(s, 'bob')).game;
        return game !== null && game.rematch_offer_by !== own ? true : null;
      },
      { maxMs: 10_000, description: "Bob's answer is taken" }
    );
  },
});
