import { expect } from 'bun:test';
import {
  openingLookup,
  type Reply,
} from '@product/chess-study-client/opening-lookup';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import {
  type HarnessWorld,
  recall,
  remember,
} from '@product/test-world-harness/spec-world';
import { Chess } from 'chess.js';

function after(san: string) {
  const board = new Chess();
  board.move(san);
  return board;
}

class PublicSample {
  requests = 0;
  offline = false;
  moves: Reply[] | null | undefined;
  constructor(private readonly file: unknown) {}
  readonly lookup = openingLookup(async () => {
    this.requests++;
    if (this.offline) throw new Error('offline');
    return Response.json(this.file);
  });
}

function sample(w: HarnessWorld, actor: Actor) {
  const data = recall(w, 'sample:' + actor);
  if (!(data instanceof PublicSample))
    throw new Error('missing opening sample');
  return data;
}

Given(
  '{actor} has a public sample after {string} with 30 Black wins, 10 draws and 10 White wins for {string}',
  (w, actor: Actor, san: string, reply: string) => {
    const board = after(san);
    const key = board.fen().split(' ').slice(0, 4).join(' ');
    const move = board.move(reply);
    remember(
      w,
      'sample:' + actor,
      new PublicSample({ [key]: [[move.lan, 10, 10, 30]] })
    );
  }
);
When(
  '{actor} explores replies to {string}',
  async (w, actor: Actor, san: string) => {
    const book = sample(w, actor);
    book.moves = await book.lookup(after(san).fen());
  }
);
When(
  '{actor} explores replies to {string} without a connection',
  async (w, actor: Actor, san: string) => {
    const book = sample(w, actor);
    book.offline = true;
    book.moves = await book.lookup(after(san).fen());
  }
);
Then(
  '{actor} finds {string} played 50 times with {int} percent of the points for Black',
  (w, actor: Actor, san: string, score: number) => {
    expect(sample(w, actor).moves?.[0]).toMatchObject({
      san,
      games: 50,
      score,
    });
  }
);
Then('{actor} finds no public moves for this position', (w, actor: Actor) => {
  expect(sample(w, actor).moves).toEqual([]);
});
Then(
  '{actor} cannot load the public games for this position',
  (w, actor: Actor) => {
    expect(sample(w, actor).moves).toBeNull();
  }
);
Then(
  '{actor} has requested just one public opening file',
  (w, actor: Actor) => {
    expect(sample(w, actor).requests).toBe(1);
  }
);
