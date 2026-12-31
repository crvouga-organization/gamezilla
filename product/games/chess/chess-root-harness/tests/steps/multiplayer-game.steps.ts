import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { squareOf } from '@product/chess-root-harness/chess-board-input';
import {
  moveMultiplayerPieceWithKeyboard,
  multiplayerPosition,
} from '@product/chess-root-harness/chess-multiplayer-board';
import {
  acceptedMoves,
  bothBoards,
  winner,
} from '@product/game-matchmaking-harness/matched-game-world';
import { Given, Then, When } from '@product/test-world-harness/define';
import { accountIdOf } from '@product/test-world-harness/identity';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { givenBegunGame, givenGame, playOnOwnBoard } from './multiplayer-world';

Given(
  '{actor} is White and {actor} is Black in a {word} multiplayer game after e4 and e5',
  givenBegunGame
);
Given(
  '{actor} is White and {actor} is Black after multiplayer moves f3, e5, g4',
  async (w, a: Actor, b: Actor) => {
    await givenGame(w, a, b);
    await acceptedMoves(w, ['f2f3', 'e7e5', 'g2g4']);
  }
);
When(
  '{actor} plays {word} to {word} as a multiplayer move',
  async (w, actor: Actor, from: string, to: string) => {
    await playOnOwnBoard(w, actor, from + to);
  }
);
Then('{actor} has the multiplayer turn', async (w, actor: Actor) => {
  const owner = await w.s.read(accountIdOf, actor);
  expect((await bothBoards(w)).turn).toBe(present(owner, 'owner'));
});

Then('both multiplayer boards still show two moves', async (w) => {
  expect((await bothBoards(w)).revision).toBe(2);
});

Then(
  'both people see {actor} won the multiplayer game by checkmate',
  (w, actor: Actor) => winner(w, actor, 'checkmate')
);

Given(
  '{actor} has queued {word} to {word} on his multiplayer board',
  async (w, actor: Actor, from: string, to: string) => {
    const before = await bothBoards(w);
    await w.s.apply(moveMultiplayerPieceWithKeyboard, actor, from + to);
    expect((await w.s.read(multiplayerPosition, actor)).premoves).toEqual([
      { from: squareOf(from), to: squareOf(to) },
    ]);
    expect((await bothBoards(w)).revision).toBe(before.revision);
  }
);

Given(
  '{actor} has also queued {word} to {word} on his multiplayer board',
  async (w, actor: Actor, from: string, to: string) => {
    await w.s.apply(moveMultiplayerPieceWithKeyboard, actor, from + to);
    expect((await w.s.read(multiplayerPosition, actor)).premoves).toHaveLength(
      2
    );
  }
);

Then(
  '{actor} has only {word} to {word} queued on his multiplayer board',
  async (w, actor: Actor, from: string, to: string) => {
    expect((await w.s.read(multiplayerPosition, actor)).premoves).toEqual([
      { from: squareOf(from), to: squareOf(to) },
    ]);
  }
);

Then(
  '{actor} has no queued multiplayer reply and his knight remains on c3',
  async (w, actor: Actor) => {
    const board = await w.s.read(multiplayerPosition, actor);
    expect(board.premoves).toEqual([]);
    expect(board.pieces).toContainEqual(
      expect.objectContaining({ square: 'c3', piece: 'bn' })
    );
  }
);

Then(
  'both multiplayer boards show the knights on f3 and c6 after four moves',
  async (w) => {
    const game = await bothBoards(w, (g) => g.revision === 4);
    expect(game.fen.split(' ')[0]).toBe(
      'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R'
    );
  }
);
