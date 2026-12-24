import { expect, test } from 'bun:test';
import {
  partition,
  restartApp,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import {
  establishPongLocalStage,
  finishLocalPong,
  prepareLocalPongViewer,
  startLocalPong,
} from '@product/pong-harness/pong-local-actions';
import { joinSharedPong } from '@product/pong-harness/pong-shared-actions';
import { pongView } from '@product/pong-harness/pong-view';
import { openHarness } from './open-pong-harness';

// regression: pong-local-finish-after-reconnect
test('the reconnected full match with seed 6 reaches a winning score', async () => {
  await using s = await openHarness({ seed: 6 });
  await s.apply(establishPongLocalStage, {
    opponent: 'person',
    stage: 'ready',
  });
  await s.apply(prepareLocalPongViewer);
  await s.apply(joinSharedPong);
  await s.apply(restartApp, 'alice');
  await s.apply(startLocalPong);
  await s.apply(partition, 'alice');
  await s.apply(restoreActorConnection, 'alice');
  await s.apply(finishLocalPong);
  const court = await s.read(pongView);
  expect(court.stage).toBe('finished');
  expect(Math.max(court.score.left, court.score.right)).toBe(11);
}, 60_000);
