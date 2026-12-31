import { expect } from 'bun:test';
import {
  canConfirmMatchedMove,
  chooseMatchedMove,
  resolveMatchedMove,
  shownMultiplayerBoard,
} from '@product/chess-root-harness/chess-multiplayer-board';
import { givenMultiplayerPosition } from '@product/game-matchmaking-harness/matched-game-fixtures';
import {
  bothBoards,
  matchedGameOf,
} from '@product/game-matchmaking-harness/matched-game-world';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { Chess } from 'chess.js';
import { givenGame, watchOwnGame } from './multiplayer-world';

const revision = 'chess:before-revision';
const before = 'chess:before-confirmation';
Given(
  '{actor} is White against {actor} with the default move setting at {word}',
  async (w, white: Actor, black: Actor, clock: string) => {
    const game = await givenGame(w, white, black, clock);
    w.memo.set(before, game.fen);
    w.memo.set(revision, game.revision);
    await watchOwnGame(w, [white]);
  }
);

async function position(w: HarnessWorld, actor: Actor, fen: string) {
  const game = await matchedGameOf(w, actor);

  await w.s.apply(givenMultiplayerPosition, actor, { gameId: game.id, fen });
  const ready = await bothBoards(w, (g) => g.fen === fen && g.revision === 2);
  w.memo.set(before, fen);
  w.memo.set(revision, ready.revision);
}

Given('{actor} can promote on a8 in the matched game', (w, actor: Actor) =>
  position(w, actor, '4k3/P6p/8/8/8/8/8/4K3 w - - 0 1')
);
Given(
  '{actor} has a running chess clock after two knight moves',
  (w, actor: Actor) =>
    position(
      w,
      actor,
      'rnbqkb1r/pppppppp/5n2/8/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 2 2'
    )
);

When(
  '{actor} picks {word} then {word} on her matched chessboard',
  (w, actor: Actor, from: string, to: string) =>
    w.s.apply(chooseMatchedMove, actor, 'tap', { from, to })
);
When(
  '{actor} drags {word} to {word} on her matched chessboard',
  (w, actor: Actor, from: string, to: string) =>
    w.s.apply(chooseMatchedMove, actor, 'drag', { from, to })
);
When('{actor} confirms her chess move', (w, actor: Actor) =>
  w.s.apply(resolveMatchedMove, actor, 'confirm')
);
When('{actor} cancels her chess move', (w, actor: Actor) =>
  w.s.apply(resolveMatchedMove, actor, 'cancel')
);
When('{actor} chooses a knight on her matched chessboard', (w, actor: Actor) =>
  w.s.apply(resolveMatchedMove, actor, 'knight')
);

async function unchanged(w: HarnessWorld) {
  const game = await bothBoards(w);
  expect(game.fen).toBe(String(w.memo.get(before)));
  expect(game.revision).toBe(Number(w.memo.get(revision)));
}

Then(
  '{actor} can confirm her move and both shared boards are unchanged',
  async (w, actor: Actor) => {
    expect(await w.s.read(canConfirmMatchedMove, actor)).toBe(true);
    await unchanged(w);
  }
);
Then(
  '{actor} sees her pawn back on e2 and both shared boards are unchanged',
  async (w, actor: Actor) => {
    await unchanged(w);
    expect(await w.s.read(canConfirmMatchedMove, actor)).toBe(false);
    expect((await w.s.read(shownMultiplayerBoard, actor)).pieces).toBe(
      String(w.memo.get(before)).split(' ')[0] ?? ''
    );
  }
);
Then('{actor} has no chess move left to confirm', async (w, actor: Actor) => {
  expect(await w.s.read(canConfirmMatchedMove, actor)).toBe(false);
  expect((await bothBoards(w)).fen).toBe(String(w.memo.get(before)));
});
Then('both players see only the chess move {word}', async (w, uci: string) => {
  const expected = new Chess(String(w.memo.get(before)));
  expected.move(uci);
  const game = await bothBoards(
    w,
    (g) => g.revision === Number(w.memo.get(revision)) + 1
  );
  expect(game.fen).toBe(expected.fen());
});
