import { expect } from 'bun:test';
import {
  closeApp,
  reopenApp,
} from '@product/game-matchmaking-harness/matched-game-app.steps';
import {
  gameCommand,
  matchedGameOf,
  move,
  ownerOf,
  pairOf,
  sameBoards,
} from '@product/game-matchmaking-harness/matched-game-world';
import { setMultiplayerConnection } from '@product/game-matchmaking-harness/multiplayer-connection';
import {
  multiplayerText,
  multiplayerView,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import { passMultiplayerTime } from '@product/game-matchmaking-harness/multiplayer-time';
import {
  DRAWN_BY_ABSENCE,
  matchPresence,
} from '@product/game-matchmaking-shared/match-presence';
import { matchRoomTopic } from '@product/game-matchmaking-shared/match-room';
import { nameEveryoneSeesOf } from '@product/profile-harness/identity-reads';
import { leaveApp } from '@product/test-world-harness/actions';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { present } from '../present-value';
import {
  ABSENCE_COUNTDOWN,
  absenceCountdown,
  secondsLeft,
} from './absence-countdown';
import { nextVictoryMove, otherDevice, told } from './matched-game';
import { deviceOffline } from './matched-game-connection';
import { openOn } from './matched-game-shown.steps';

const SECOND_MS = 1_000;
const NOTICED_MS = 30_000;

async function untilConnected(
  w: HarnessWorld,
  actor: string,
  here: boolean
): Promise<number> {
  const game = await matchedGameOf(w, actor);
  const person = await ownerOf(w, actor);
  const seen = await w.s.until(
    async (s) =>
      matchPresence(
        await s.harness.roomNode.services.read(matchRoomTopic(game.id))
      )[person] ?? null,
    { pred: (entry) => entry?.here === here, maxMs: NOTICED_MS }
  );
  return present(seen, `when ${actor} came or went`).since;
}

async function bothThere(w: HarnessWorld): Promise<void> {
  for (const actor of pairOf(w)) {
    const game = await matchedGameOf(w, actor);
    const person = await ownerOf(w, actor);
    await w.s.until(
      (s) =>
        s.harness.roomNode
          .inspect(matchRoomTopic(game.id))
          ?.roster.some((entry) => entry.id === person) ?? false,
      { pred: (here) => here, maxMs: NOTICED_MS }
    );
  }
}

async function waitUntil(w: HarnessWorld, atMs: number): Promise<void> {
  const now = await w.s.read((s) => s.harness.clock.now());
  await w.s.apply(passMultiplayerTime, Math.max(0, atMs - now));
}

async function comeBack(w: HarnessWorld, actor: string): Promise<void> {
  await w.s.apply(setMultiplayerConnection, actor, true);
  await untilConnected(w, actor, true);
}

async function finishedFor(w: HarnessWorld, actor: string) {
  return present(
    await w.s.until(async (s) => (await multiplayerView(s, actor)).game, {
      pred: (seen) => seen !== null && seen.outcome !== 'ongoing',
    }),
    `${actor}'s finished game`
  );
}

Given(
  '{actor} has been away from the matched game for {int} seconds',
  async (w, actor: string, seconds: number) => {
    await bothThere(w);
    await deviceOffline(w, actor);
    const since = await untilConnected(w, actor, false);
    await waitUntil(w, since + seconds * SECOND_MS);
  }
);
Given(
  'an interruption has kept both people away from the matched game for {int} seconds',
  async (w, seconds: number) => {
    await bothThere(w);
    let since = 0;
    for (const person of pairOf(w)) await deviceOffline(w, person);
    for (const person of pairOf(w))
      since = Math.max(since, await untilConnected(w, person, false));
    await waitUntil(w, since + seconds * SECOND_MS);
  }
);
Given(
  '{actor} has kept the matched game in the background for {int} seconds',
  async (w, actor: string, seconds: number) => {
    await bothThere(w);
    await w.s.apply(leaveApp, actor);
    await w.s.apply(passMultiplayerTime, seconds * SECOND_MS);
  }
);

const restartMatchServer = scenarioAction({
  name: 'restartMatchServer',
  act: async (s, topic: string) => {
    const node = s.harness.roomNode;
    const saved = present(node.exportTopic(topic), 'the saved match room');
    node.dropTopic(topic);
    await node.replaceTopic(topic, { ...saved, dedup: saved.dedup ?? {} });
  },
});

Given(
  'the matched game server restarted after {int} seconds with both people away',
  async (w, seconds: number) => {
    await bothThere(w);
    const [first, second] = pairOf(w);
    const topic = matchRoomTopic((await matchedGameOf(w, first)).id);
    await closeApp(w, second);
    await untilConnected(w, second, false);
    await closeApp(w, first);
    await w.s.apply(passMultiplayerTime, seconds * SECOND_MS);
    await w.s.apply(restartMatchServer, topic);
  }
);
Given(
  '{actor} reopens the matched game after the restart',
  async (w, actor: string) => {
    await reopenApp(w, actor);
    await openOn(w, actor);
    await untilConnected(w, actor, true);
  }
);

Given(
  '{actor} closed the app {int} seconds ago during the matched game',
  async (w, actor: string, seconds: number) => {
    await bothThere(w);
    await closeApp(w, actor);
    const since = await untilConnected(w, actor, false);
    await waitUntil(w, since + seconds * SECOND_MS);
  }
);
Given(
  '{actor} has twice come back after {int} seconds away from the matched game',
  async (w, actor: string, seconds: number) => {
    await bothThere(w);
    for (const _absence of ['first', 'second']) {
      await deviceOffline(w, actor);
      const since = await untilConnected(w, actor, false);
      await waitUntil(w, since + seconds * SECOND_MS);
      await comeBack(w, actor);
    }
  }
);
Given(
  '{actor} is back in the matched game on another device',
  async (w, actor: string) => {
    await openOn(w, await otherDevice(w, actor));
    await untilConnected(w, actor, true);
  }
);
Given('{actor} is back in the matched game', (w, actor: string) =>
  comeBack(w, actor)
);
Given('{actor} has made her move', async (w, actor: string) => {
  const game = await matchedGameOf(w, actor);
  const reply = await move(w, actor, nextVictoryMove(w, game.revision));
  expect(reply.result.ok).toBe(true);
  const [first, second] = pairOf(w);
  await sameBoards(w, first, second, (seen) => seen.revision > game.revision);
});
Given('{int} seconds have passed in the matched game', (w, seconds: number) =>
  w.s.apply(passMultiplayerTime, seconds * SECOND_MS)
);

When('{actor} claims the win of the matched game', async (w, actor: string) => {
  await gameCommand(w, actor, 'claimMultiplayerWin');
});
When('{actor} claims a draw in the matched game', async (w, actor: string) => {
  await gameCommand(w, actor, 'claimMultiplayerDraw');
});

Then(
  '{actor} sees that she may claim the win or a draw in {int} seconds',
  async (w, actor: string, seconds: number) => {
    const shown = await absenceCountdown(w, actor, seconds);
    expect(shown).toContain('You may claim the win or a draw in');
    expect(secondsLeft(shown)).toBe(seconds);
    await w.s.apply(passMultiplayerTime, SECOND_MS);
    const next = await absenceCountdown(w, actor, seconds - 1);
    expect(secondsLeft(next)).toBe(seconds - 1);
  }
);
Then(
  '{actor} sees that {actor} may claim the win or a draw before {int} seconds pass',
  async (w, away: string, waiting: string, seconds: number) => {
    const name = present(await w.s.read(nameEveryoneSeesOf, waiting), waiting);
    const shown = await absenceCountdown(w, away, seconds);
    expect(shown).toContain(`${name} may claim the win or a draw in`);
    expect(shown).not.toContain('You may claim');
    expect(secondsLeft(shown)).toBeGreaterThan(0);
    expect(secondsLeft(shown)).toBeLessThanOrEqual(seconds);
  }
);
Then('{actor} sees no countdown to a claim', async (w, actor: string) => {
  await w.s.until((s) => multiplayerText(s, actor, ABSENCE_COUNTDOWN), {
    pred: (shown) => shown === null,
  });
});
Then(
  '{actor} sees the matched game is drawn because {actor} stayed away',
  async (w, claimant: string, absent: string) => {
    const game = await finishedFor(w, claimant);
    expect([game.white_id, game.black_id]).toContain(await ownerOf(w, absent));
    expect(game.outcome).toBe('draw');
    expect(game.reason).toBe(DRAWN_BY_ABSENCE);
  }
);
Then(
  '{actor} sees {actor} lost the matched game by staying away',
  async (w, winner: string, loser: string) => {
    const owner = await ownerOf(w, winner);
    const game = await finishedFor(w, winner);
    expect([game.white_id, game.black_id].toSorted()).toEqual(
      [owner, await ownerOf(w, loser)].toSorted()
    );
    expect(game.outcome).toBe(game.white_id === owner ? 'white' : 'black');
    expect(game.reason).toBe('opponent stayed away');
  }
);
Then('{actor} is told her opponent may still return', (w, actor: string) =>
  told(w, actor, 'CHESS_OPPONENT_MAY_RETURN')
);
Then('the matched game is not over for {actor}', async (w, actor: string) => {
  expect((await matchedGameOf(w, actor)).outcome).toBe('ongoing');
});
