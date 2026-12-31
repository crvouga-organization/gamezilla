import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  MID_GAME,
  matchAfter,
  STORY_NOW,
} from '@product/game-matchmaking-client/multiplayer-match.example';
import { followMatch } from '@product/game-matchmaking-client/use-watched-match';

for (const last of [null, matchAfter(MID_GAME, { outcome: 'draw' })]) {
  test(`no more snapshots after ${last?.outcome ?? 'access loss'}`, async () => {
    const time = createHarnessClock({ startMs: STORY_NOW });
    const initial = matchAfter(MID_GAME);
    let reads = 0;
    const shown: unknown[] = [];
    const close = followMatch(
      time.timers,
      async () => (++reads === 1 ? initial : last),
      (game) => shown.push(game)
    );
    await Promise.resolve();
    expect(shown).toEqual([initial]);
    time.clock.advance(3000);
    await Promise.resolve();
    expect(shown).toEqual([initial, last]);
    time.clock.advance(60000);
    expect(reads).toBe(2);
    close();
  });
}

test('leaving cancels a slow request and ignores any late reply', async () => {
  const time = createHarnessClock({ startMs: STORY_NOW });
  const requests: AbortSignal[] = [];
  const shown: unknown[] = [];
  const close = followMatch(
    time.timers,
    async (signal) => {
      requests.push(signal);
      return matchAfter(MID_GAME);
    },
    (game) => shown.push(game)
  );
  time.clock.advance(10000);
  close();
  await Promise.resolve();
  time.clock.advance(60000);
  expect(requests).toHaveLength(1);
  expect(requests[0]?.aborted).toBe(true);
  expect(shown).toEqual([]);
});
