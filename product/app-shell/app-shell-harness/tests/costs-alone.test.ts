import '@product/test-world-harness/preload';

import { test } from 'bun:test';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { operateGameSession } from '@product/game-session-harness/game-session-controls';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { startSpace, stopSpace } from '@product/spaces-harness/space-actions';
import { restartApp } from '@product/test-world-harness/actions';
import { playerIdOf } from '@product/test-world-harness/identity';
import {
  aMemberArrives,
  type MeteredApp,
  openMeteredApp,
  press,
} from './action-meter';
import { expectPlanned } from './held-to-model';
import { seedAYearOfPlay } from './year-of-play';

const MINUTE = 60_000;

async function playTheComputer({ s, pass }: MeteredApp): Promise<void> {
  await s.apply(pickGame, 'bob', 'chess');
  await s.apply(openGameChoice, 'bob', 'vs-bot');
  await s.apply(press, 'bob', 'game-session-start');
  await s.until((world) => gameSessionView(world, 'bob'), {
    pred: ({ current }) => current?.status === 'active',
  });
  await pass(MINUTE);
  await s.apply(operateGameSession, 'bob', { operation: 'resign' });
  await pass(6 * MINUTE);
}

test('what somebody alone does costs what the cost model plans', async () => {
  await using app = await openMeteredApp();
  const { s, pass, take } = app;
  take();
  await aMemberArrives(app, 'bob');
  expectPlanned('signIn', take(), { onlineReports: 1 });

  await pass(10 * MINUTE);
  take();
  await s.apply(restartApp, 'bob');
  await pass(5_000);
  expectPlanned('openUnchanged', take(), { onlineReports: 2 });

  await s.apply(startSpace, 'bob');
  await pass(MINUTE);
  expectPlanned('openSpace', take());

  await playTheComputer(app);
  expectPlanned('botGame', take());

  await s.apply(restartApp, 'bob');
  await pass(6 * MINUTE);
  expectPlanned('openAfterGame', take(), { onlineReports: 2 });

  await s.apply(stopSpace, 'bob');
  await pass(MINUTE);
  expectPlanned('stopSpace', take());

  const player = String(await s.read(playerIdOf, 'bob'));
  await s.read((world) => seedAYearOfPlay(world, player, 'spaces'));
  await s.apply(restartApp, 'bob');
  await pass(6 * MINUTE);
  take();
  await s.apply(startSpace, 'bob');
  await pass(MINUTE);
  expectPlanned('openSpace', take());

  await s.apply(restartApp, 'bob');
  await pass(6 * MINUTE);
  expectPlanned('openAgain', take(), { onlineReports: 2 });

  await s.apply(stopSpace, 'bob');
  await pass(MINUTE);
  expectPlanned('stopSpace', take());
}, 240_000);
