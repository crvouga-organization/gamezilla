import { expect, test } from 'bun:test';
import type { Driver } from '@platform/ui-testing-shared/driver';
import { gameHistoryReviewPosition } from '@product/game-session-harness/game-history-review';
import { readGameSessionTime } from '@product/game-session-harness/game-session-clocks';
import { reopenSpaceLink } from '@product/spaces-harness/space-actions';
import {
  restartApp,
  restoreNetwork,
} from '@product/test-world-harness/actions';
import { cutConnection } from '@product/test-world-harness/platform';
import { openConformanceHarness } from './conformance-world';
import { expectLeader, playArenaGame } from './tournament-chess';
import { openTournament, restartEntrant } from './tournament-ui';

async function expectFinal(ui: Driver, winner: string) {
  await ui
    .get('tournament-status')
    .expect.text('Final standings · 1 game played');
  await ui.get('tournament-pairing').expect.hidden();
  await expectLeader(ui, winner);
}

test('an offline host restart preserves the Arena deadline and the final result through reconnect and archive', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const { link, deadline, winner, fen } = await playArenaGame(s);
  const alice = await openTournament(s, 'alice');
  await s.advanceTime(deadline - (await s.read(readGameSessionTime)) - 20_000);
  await cutConnection({ s }, 'alice');
  await alice
    .get('tournament-feedback')
    .expect.text('Reconnect to update this tournament.');
  await s.apply(restartApp, 'alice');
  await s.apply(restoreNetwork);
  await s.apply(reopenSpaceLink, 'alice', link);
  const restored = await openTournament(s, 'alice');
  await restored
    .get('tournament-pairing')
    .expect.text('Invite players and set up game', { exact: false });
  await cutConnection({ s }, 'alice');
  await restored
    .get('tournament-feedback')
    .expect.text('Reconnect to update this tournament.');
  await s.advanceTime(deadline - (await s.read(readGameSessionTime)) - 1_000);
  await restored
    .get('tournament-arena-time')
    .expect.text('0:01 remaining', { exact: false });
  await restored.get('tournament-pairing').expect.visible();
  await s.advanceTime(1_000);
  await expectFinal(restored, winner);
  await s.apply(restoreNetwork);
  await restored.get('tournament-feedback').expect.hidden();
  await expectFinal(restored, winner);
  await restored.get('tournament-close').expect.text('Archive tournament');
  await restored.get('tournament-close').tap();
  await restored.get('tournament-confirm').tap();
  await restored.get('tournament-archive').expect.visible();

  const bob = await restartEntrant(s, link);
  await bob.get('tournament-archive').tap();
  await expectFinal(bob, winner);
  await bob.get('tournament-fixture').tap();
  await bob.get('game-history-review-move').expect.visible();
  expect(await s.read(gameHistoryReviewPosition, 'bob')).toBe(fen);
}, 120_000);
