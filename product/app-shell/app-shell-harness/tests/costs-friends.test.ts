import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { operateGameSession } from '@product/game-session-harness/game-session-controls';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { joinViaLink, startSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { restartApp } from '@product/test-world-harness/actions';
import { aMemberArrives, openMeteredApp } from './action-meter';
import { EIGHT_MOVES } from './eight-moves';
import { expectPlanned } from './held-to-model';

const MINUTE = 60_000;
const BYTES_PER_ONLINE_REPORT = 400;

test('a game with a friend costs what the cost model plans', async () => {
  await using app = await openMeteredApp();
  const { s, pass, take } = app;
  await aMemberArrives(app, 'alice');
  await aMemberArrives(app, 'bob');
  await s.apply(startSpace, 'alice');
  await pass(MINUTE);
  const link = present(await s.read(readSpaceLink, 'alice'), 'a space link');
  take();
  await s.apply(joinViaLink, 'bob', link);
  await pass(5_000);
  expectPlanned('joinFriend', take(), { onlineReports: 1 });

  await s.apply(establishGameSession, 'chess', {
    host: 'alice',
    first: 'alice',
    second: 'bob',
    guests: false,
  });
  await pass(5_000);
  for (const [place, [from, to]] of EIGHT_MOVES.entries()) {
    const mover = place % 2 === 0 ? 'alice' : 'bob';
    await s.apply(makeGameSessionMove, mover, 'chess', `${from}${to}`);
    await pass(5_000);
  }
  await s.apply(operateGameSession, 'bob', { operation: 'resign' });
  await pass(10 * MINUTE);
  expectPlanned('friendGame', take(), { people: 2, onlineReports: 0 });

  await s.apply(restartApp, 'bob');
  await pass(6 * MINUTE);
  const firstOpen = take();
  expectPlanned('openAfterFriend', firstOpen, { onlineReports: 3 });

  await s.apply(restartApp, 'bob');
  await pass(6 * MINUTE);
  const reopened = take();
  expectPlanned('openSharedAgain', reopened, { onlineReports: 3 });
  expect(
    reopened.sentBytes - reopened.onlineReports * BYTES_PER_ONLINE_REPORT
  ).toBeLessThanOrEqual(
    firstOpen.sentBytes - firstOpen.onlineReports * BYTES_PER_ONLINE_REPORT
  );
}, 240_000);
