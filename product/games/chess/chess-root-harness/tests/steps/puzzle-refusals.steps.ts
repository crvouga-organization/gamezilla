import { expect } from 'bun:test';
import { readPuzzleState } from '@product/game-session-harness/puzzle-probe';
import type { HostPuzzleCommand } from '@product/game-session-harness/puzzle-room-probe';
import { attemptHostPuzzleCommand } from '@product/game-session-harness/puzzle-room-probe';
import { stepThroughPuzzleLine } from '@product/game-session-harness/puzzle-screen';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';

When(
  '{actor} {puzzleCommandAttempt}',
  async (w, actor: Actor, command: HostPuzzleCommand) => {
    await w.s.apply(attemptHostPuzzleCommand, actor, actor, command);
  }
);

Then(
  "{actor}'s puzzle remains {word}",
  async (w, actor: Actor, state: string) => {
    expect(await w.s.read(readPuzzleState, actor)).toBe(state);
  }
);

When(
  '{actor} steps forward one move in the puzzle',
  async (w, actor: Actor) => {
    await w.s.apply(stepThroughPuzzleLine, actor, 'forward');
  }
);

When(
  '{actor} tries to show the solution from that earlier position',
  async (w, actor: Actor) => {
    await w.s.apply(attemptHostPuzzleCommand, actor, actor, 'show-line');
  }
);

const returnFromEarlierBoard = scenarioAction({
  name: 'returnFromEarlierBoard',
  act: async (s, actor: Actor) => {
    const ui = await actorUi(s, actor);
    await ui.get('chess-puzzle-return-live').tap();
    await ui
      .get('chess-puzzle-return-live')
      .expect.hidden({ timeoutMs: 20000 });
  },
});

When(
  '{actor} returns from the earlier board to the latest move',
  async (w, actor: Actor) => {
    await w.s.apply(returnFromEarlierBoard, actor);
  }
);

Given(
  '{actor} has returned from the earlier board to the latest move',
  async (w, actor: Actor) => {
    await w.s.apply(returnFromEarlierBoard, actor);
  }
);
