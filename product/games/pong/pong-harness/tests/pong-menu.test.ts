import { expect, test } from 'bun:test';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import { configureGameSessionChoice } from '@product/game-session-harness/game-session-ui';
import {
  beginLocalPong,
  establishLocalPong,
  finishPongCountdown,
  winPongPoint,
} from '@product/pong-harness/pong-actions';
import { establishPongLocalStage } from '@product/pong-harness/pong-local-actions';
import {
  pongActivity,
  pongScoreboard,
  pongView,
} from '@product/pong-harness/pong-view';
import { restartApp } from '@product/test-world-harness/actions';
import { openHarness } from './open-pong-harness';

test('a simulation-only registration reaches the shared game-session choices', async () => {
  // regression: simulation-client-catalog-dropped-registration
  await using s = await openHarness();
  await s.apply(establishLocalPong, false);
  expect((await s.read(readGameSessionScreen, 'alice'))?.current?.status).toBe(
    'configuring'
  );
});

// regression: finished-local-pong-fixture-runs-past-victory-budget
test('the finished local Pong fixture plays a deciding point against Bob', async () => {
  await using s = await openHarness({ seed: 1 });
  await s.apply(establishPongLocalStage, {
    actor: 'alice',
    opponent: 'person',
    stage: 'finished',
  });
  const court = await s.read(pongView);
  expect(court.stage).toBe('finished');
  expect(Math.max(court.score.left, court.score.right)).toBe(1);
}, 60_000);

// regression: pong-scoring-reopen-after-serve
test('reopening immediately after the serve preserves a one-point match', async () => {
  await using s = await openHarness();
  await s.apply(establishLocalPong, true, 1);
  await s.apply(finishPongCountdown);
  await s.apply(restartApp, 'alice');
  const reopened = await s.until(pongScoreboard, {
    maxMs: 1000,
    stepMs: 20,
    pred: (board) => board?.stage === 'playing',
  });
  expect(reopened).toMatchObject({
    stage: 'playing',
    targetScore: 1,
    score: { left: 0, right: 0 },
  });
  await s.apply(winPongPoint, 'right');
  await s.advanceTime(5000);
  expect(await s.read(pongScoreboard)).toMatchObject({
    stage: 'finished',
    score: { left: 0, right: 1 },
    winner: 'right',
  });
}, 60_000);

test('a configured spin match keeps its rules and target after the app reopens', async () => {
  await using s = await openHarness();
  await s.apply(establishLocalPong, false, 3);
  for (const choice of ['returns=spin', 'scoring=deuce']) {
    await s.apply(configureGameSessionChoice, 'alice', {
      operation: 'rules',
      choice,
    });
  }
  await s.apply(beginLocalPong, 3);
  await s.apply(finishPongCountdown);
  await s.apply(restartApp, 'alice');
  expect((await s.read(pongScoreboard)).targetScore).toBe(3);
  const display = await s.read(pongActivity);
  expect(display).toContain('Spin');
  expect(display).toContain('Cap 8');
}, 60000);
