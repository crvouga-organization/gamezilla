import { expect } from 'bun:test';
import { readGameSessionIdentity } from '@product/game-session-harness/game-session-identity';
import {
  firstLegalMove,
  makeGameSessionMove,
} from '@product/game-session-harness/game-session-moves';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import {
  recordedLine,
  recordedMove,
} from '@product/game-session-harness/played-rules';
import { joinViaLink } from '@product/spaces-harness/space-actions';
import { deviceControlStatus } from '@product/spaces-harness/space-device-control-ui';
import {
  partition,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import {
  returnToTabs,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { otherDevice } from '@product/test-world-harness/platform';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { current, identityOf, race } from './game-session-set-up-world';
import { gameOf, sideOf, spaceLinkOf, turnGameOf } from './game-world';

const SECOND_MS = 1000;
const CAUGHT_UP_MS = 5 * SECOND_MS;

async function secondDevice(w: HarnessWorld, actor: Actor): Promise<string> {
  const device = otherDevice(actor);
  const game = await current(w);
  await w.s.apply(signInWithGoogleAsAccount, device, actor);
  await w.s.apply(returnToTabs, device);
  await w.s.apply(joinViaLink, device, await spaceLinkOf(w));
  await w.s.until((s) => gameSessionView(s, device), {
    pred: (seen) => seen.current?.id === game.id,
    maxMs: CAUGHT_UP_MS,
  });
  expect(await w.s.read(readGameSessionIdentity, device)).toBe(
    await identityOf(w, actor)
  );
  return device;
}

async function bothDevices(
  w: HarnessWorld,
  actor: Actor,
  pred: (seen: Awaited<ReturnType<typeof gameSessionView>>) => boolean
) {
  const shown = [];
  for (const device of [actor, otherDevice(actor)])
    shown.push({
      device,
      seen: await w.s.until((s) => gameSessionView(s, device), {
        pred,
        maxMs: CAUGHT_UP_MS,
      }),
    });
  return shown;
}

Given(
  '{actor} has the game session open on another device',
  async (w, actor: Actor) => {
    await secondDevice(w, actor);
  }
);
Given(
  "{actor}'s other device is offline with the game session open",
  async (w, actor: Actor) => {
    const device = await secondDevice(w, actor);
    await w.s.apply(partition, device);
    await w.s.advanceTime(SECOND_MS);
    expect((await w.s.read(gameSessionView, device)).connected).toBe(false);
  }
);

When(
  '{actor} returns to the game session on another device',
  async (w, actor: Actor) => {
    await secondDevice(w, actor);
  }
);
When(
  '{actor} makes her move on both devices at the same time',
  async (w, actor: Actor) => {
    const game = await current(w);
    const choice = {
      operation: 'move',
      uci: firstLegalMove(turnGameOf(w), game.fen),
      ply: game.moves.length,
    } as const;
    await race(w, [
      { actor, choice },
      { actor: otherDevice(actor), choice },
    ]);
  }
);
When("{actor}'s other device comes back online", async (w, actor: Actor) => {
  const device = otherDevice(actor);
  await w.s.apply(restoreActorConnection, device);
  await w.s.until((s) => gameSessionView(s, device), {
    pred: (seen) => seen.connected,
    maxMs: CAUGHT_UP_MS,
  });
});
When(
  '{actor} makes a move on her offline other device',
  async (w, actor: Actor) => {
    await w.s.apply(
      makeGameSessionMove,
      otherDevice(actor),
      gameOf(w).shared.id
    );
  }
);

Then(
  "it is {actor}'s turn on both of {actor}'s devices",
  async (w, mover: Actor, actor: Actor) => {
    const turn = await sideOf(w, mover);
    const own = await sideOf(w, actor);
    const identity = await identityOf(w, actor);
    const roles = [];
    for (const { device, seen } of await bothDevices(
      w,
      actor,
      (view) => view.current?.turn === turn
    )) {
      const role = await w.s.read(deviceControlStatus, device);
      roles.push(role);
      expect(seen.current?.turn).toBe(turn);
      expect(seen.myId).toBe(identity);
      expect(seen.current?.[own].person).toBe(identity);
      expect(seen.mySide).toBe(role === 'controlling' ? own : null);
      if (role === 'following') {
        expect(seen.gates['move']).toBe(false);
        expect(seen.gates['play']).toBe(false);
        expect(seen.ownHand).toBeNull();
        expect(seen.ownCommitment).toBeNull();
      }
    }
    expect(roles.sort()).toEqual(['controlling', 'following']);
  }
);
Then(
  "both of {actor}'s devices keep her move and board",
  async (w, actor: Actor) => {
    const first = recordedLine(
      turnGameOf(w),
      turnGameOf(w).fixtures.firstSideVictory.slice(0, 1)
    );
    const game = await current(w);
    for (const device of [actor, otherDevice(actor)]) {
      const seen = await w.s.read(gameSessionView, device);
      expect(seen.current?.moves.map((move) => move.uci)).toEqual(first);
      expect(seen.current?.id).toBe(game.id);
      expect(seen.displayFen).toBe(game.fen);
    }
  }
);
Then('the move list shows her move once', async (w) => {
  const game = await current(w);
  const initial = gameOf(w).shared.registration.rules.initial();
  expect(game.moves.map((move) => move.uci)).toEqual([
    recordedMove(
      turnGameOf(w),
      initial,
      firstLegalMove(turnGameOf(w), initial)
    ),
  ]);
});
Then(
  "both of {actor}'s devices show her victory by resignation",
  async (w, actor: Actor) => {
    const outcome = `${await sideOf(w, actor)} wins by resignation`;
    for (const { seen } of await bothDevices(
      w,
      actor,
      (view) => view.current?.status === 'completed'
    ))
      expect(seen.current?.outcome).toBe(outcome);
  }
);
