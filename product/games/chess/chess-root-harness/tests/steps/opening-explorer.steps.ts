import { expect } from 'bun:test';
import {
  namedOpeningMoves,
  openingLookup,
  openingScores,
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
  position = '';
  moves: Reply[] | null | undefined;
  constructor(private readonly file: unknown) {}
  readonly lookup = openingLookup(async () => {
    this.requests++;
    if (this.offline) throw new Error('offline');
    return Response.json(this.file);
  });
  async explore(san: string) {
    this.position = after(san).fen();
    this.moves = await this.lookup(this.position);
  }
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
Given(
  '{actor} has a public sample after {string} where Black scored 52 percent in 250 games with e5, 65 percent in 100 games with e6 and won all 99 games with c6',
  (w, actor: Actor, san: string) => {
    const key = after(san).fen().split(' ').slice(0, 4).join(' ');
    remember(
      w,
      'sample:' + actor,
      new PublicSample({
        [key]: [
          ['c7c6', 0, 0, 99],
          ['e7e6', 30, 10, 60],
          ['e7e5', 110, 20, 120],
        ],
      })
    );
  }
);
When('{actor} explores replies to {string}', (w, actor: Actor, san: string) =>
  sample(w, actor).explore(san)
);
When(
  '{actor} explores replies to {string} without a connection',
  async (w, actor: Actor, san: string) => {
    const book = sample(w, actor);
    book.offline = true;
    await book.explore(san);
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
  '{actor} can try {string} as {string} from local opening names without public results',
  (w, actor: Actor, san: string, name: string) => {
    const moves = namedOpeningMoves(sample(w, actor).position);
    const reply = moves.find((move) => move.san === san);
    expect(reply).toMatchObject({ san, name });
    expect(reply).not.toHaveProperty('score');
  }
);
Then(
  '{actor} finds the most played replies in order {string}',
  (w, actor: Actor, order: string) => {
    expect(sample(w, actor).moves?.map((move) => move.san)).toEqual(
      order.split(' ')
    );
  }
);
Then(
  '{actor} finds the replies ranked by share of points in order {string}',
  (w, actor: Actor, order: string) => {
    expect(
      openingScores(sample(w, actor).moves ?? []).map((move) => move.san)
    ).toEqual(order.split(' '));
  }
);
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
