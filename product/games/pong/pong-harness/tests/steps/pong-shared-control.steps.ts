import { expect } from 'bun:test';
import {
  arrangeSharedPong,
  establishSharedPong,
  guideSharedPong,
  joinSharedPong,
} from '@product/pong-harness/pong-shared-actions';
import {
  type PongPlace,
  pongAbsenceView,
  pongSharedView,
} from '@product/pong-harness/pong-shared-view';
import type { PongPaddle } from '@product/pong-harness/pong-view';
import { Given, Then, When } from '@product/test-world-harness/define';

Given(
  'Alice and Bob were paired up for Pong with Alice at the left paddle',
  (w) => w.s.apply(establishSharedPong)
);
Given(
  "{actor}'s Pong paddle is at the {pongPlace}",
  (w, actor: string, place: PongPlace) =>
    w.s.apply(arrangeSharedPong, actor, place)
);
Given(
  "{actor} is in {actor}'s space with no Pong paddle",
  (w, actor: string, host: string) => w.s.apply(joinSharedPong, actor, host)
);
When("{actor} joins {actor}'s space", (w, actor: string, host: string) =>
  w.s.apply(joinSharedPong, actor, host)
);
When(
  "{actor} (tries to )guide(s) Pong's {pongPaddle} paddle to the {pongPlace}",
  (w, actor: string, paddle: PongPaddle, place: PongPlace) =>
    w.s.apply(guideSharedPong, actor, paddle, place)
);

Then(
  "{actor} sees Pong's {pongPaddle} paddle at the {pongPlace}",
  async (w, actor: string, paddle: PongPaddle, place: PongPlace) => {
    const shown = await w.s.until((s) => pongSharedView(s, actor), {
      pred: (view) => view.paddlePlace.get(paddle) === place,
    });
    expect(shown.paddlePlace.get(paddle)).toBe(place);
  }
);
Then(
  "{actor} and {actor} see Pong's {pongPaddle} paddle at the {pongPlace}",
  async (
    w,
    ...[first, second, paddle, place]: [string, string, PongPaddle, PongPlace]
  ) => {
    for (const actor of [first, second]) {
      const shown = await w.s.until((s) => pongSharedView(s, actor), {
        pred: (view) => view.paddlePlace.get(paddle) === place,
      });
      expect(shown.paddlePlace.get(paddle)).toBe(place);
    }
  }
);
Then(
  '{actor} cannot guide the {pongPaddle} paddle because it belongs to {actor}',
  async (w, actor: string, paddle: PongPaddle, owner: string) => {
    const shown = await w.s.read(pongSharedView, actor);
    expect(shown.controlledPaddles).not.toContain(paddle);
    expect(shown.owners.get(paddle)?.toLowerCase()).toContain(owner);
  }
);
Then(
  '{actor} cannot guide either paddle because neither belongs to her',
  async (w, actor: string) => {
    expect((await w.s.read(pongSharedView, actor)).controlledPaddles).toEqual(
      []
    );
  }
);
Then(
  '{actor} cannot guide their paddle while {actor} has no connection',
  async (w, actor: string, offline: string) => {
    expect(
      await w.s.read(
        (s) =>
          s.actors.get(offline)?.network.isOffline() === true ||
          s.session.network
            .partitions()
            .some((pair) => pair[0] === offline || pair[1] === offline)
      )
    ).toBe(true);
    expect(
      (
        await w.s.until((s) => pongSharedView(s, actor), {
          pred: (view) => view.controlledPaddles.length === 0,
        })
      ).controlledPaddles
    ).toEqual([]);
  }
);
Then(
  '{actor} sees that she wins Pong before {int} seconds pass',
  async (w, actor: string, seconds: number) => {
    const { countdown } = await w.s.until((s) => pongAbsenceView(s, actor), {
      pred: (view) => view.countdown !== null,
    });
    expect(countdown).toContain('You win in');
    const left = Number(/0:(\d{2})\s*$/.exec(countdown ?? '')?.[1]);
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(seconds);
  }
);
Then('{actor} has won the game of Pong', async (w, actor: string) => {
  const { outcome } = await w.s.until((s) => pongAbsenceView(s, actor), {
    pred: (view) => view.outcome !== 'ongoing',
  });
  expect(outcome).toBe('white');
});
Then('{actor} sees no countdown to a win in Pong', async (w, actor: string) => {
  await w.s.until((s) => pongAbsenceView(s, actor), {
    pred: (view) => view.countdown === null,
  });
});
