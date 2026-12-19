import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import { gameHistoryReviewPosition } from '@libs/game-session-harness-ts/game-history-review';
import { openGameSessions } from '@libs/game-session-harness-ts/game-navigation';
import { readGameSessionTime } from '@libs/game-session-harness-ts/game-session-clocks';
import {
  joinGameSessions,
  playRemainingGameSessionMoves,
} from '@libs/game-session-harness-ts/game-session-lineup';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { restartApp, restoreNetwork } from '@libs/harness-ts/actions';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { cutConnection } from '@libs/harness-ts/platform';
import { nameEveryoneSeesOf } from '@libs/profile-harness-ts/profile-ui-reads';
import {
  reopenSpaceLink,
  startSpace,
} from '@libs/spaces-harness-ts/space-actions';
import { readSpaceLink } from '@libs/spaces-harness-ts/spaces-ui-reads';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

async function tournaments(s: OpenHarness, actor: string) {
  await s.read(bringToFront, actor);
  await s.apply(openGameHistory, actor);
  const ui = await s.read(actorUi, actor);
  await ui.get('game-history-tournaments').tap();
  return ui;
}

async function playArenaGame(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const link = present(await s.read(readSpaceLink, 'alice'), 'space link');
  await s.apply(openGameSessions, 'alice', 'chess');
  await s.apply(joinGameSessions, 'chess', 'alice', 'bob');
  const alice = await tournaments(s, 'alice');
  await alice.get('tournament-format-arena').tap();
  await alice.get('tournament-duration-5').tap();
  await alice.get('tournament-create').tap();
  await alice.get('tournament-registration').expect.visible();
  const bob = await tournaments(s, 'bob');
  await bob.get('tournament-join').tap();
  await bob.get('tournament-leave').expect.visible();
  await s.read(bringToFront, 'alice');
  await alice.get('tournament-start').tap();
  const deadline = (await s.read(readGameSessionTime)) + 5 * 60_000;
  await alice.get('tournament-pairing').tap();
  await s.read(bringToFront, 'bob');
  await bob.get('game-session-black-accept').tap();
  await bob.get('game-session-ready').tap();
  await s.read(bringToFront, 'alice');
  await alice.get('game-session-ready').tap();
  await alice.get('game-session-start').tap();
  await alice.get('game-session-board').expect.visible();
  await s.apply(playRemainingGameSessionMoves, 'alice', 'bob', [
    'f2f3',
    'e7e5',
    'g2g4',
    'd8h4',
  ]);
  const game = present((await s.read(gameSessionView, 'bob')).current, 'game');
  expect(game.outcome).toBe('black wins by checkmate');
  const winner = present(await s.read(nameEveryoneSeesOf, 'bob'), 'winner');
  return { link, deadline, winner, fen: game.fen };
}

async function expectFinal(
  ui: Awaited<ReturnType<typeof actorUi>>,
  winner: string
) {
  await ui
    .get('tournament-status')
    .expect.text('Final standings · 1 game played');
  await ui.get('tournament-pairing').expect.hidden();
  await ui
    .get('tournament-standing')
    .expect.text(`#1 · ${winner}`, { exact: false });
  await ui.get('tournament-standing').expect.text('3 points', { exact: false });
  await ui
    .get('tournament-fixture')
    .expect.text(`Won by ${winner}`, { exact: false });
}

test('an offline host restart preserves the Arena deadline and the final result through reconnect and archive', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const { link, deadline, winner, fen } = await playArenaGame(s);
  const alice = await tournaments(s, 'alice');
  await s.advanceTime(deadline - (await s.read(readGameSessionTime)) - 20_000);
  await cutConnection({ s }, 'alice');
  await alice
    .get('tournament-feedback')
    .expect.text('Reconnect to update this tournament.');
  await s.apply(restartApp, 'alice');
  await s.apply(restoreNetwork);
  await s.apply(reopenSpaceLink, 'alice', link);
  const restored = await tournaments(s, 'alice');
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

  await s.apply(restartApp, 'bob');
  await s.apply(reopenSpaceLink, 'bob', link);
  const bob = await tournaments(s, 'bob');
  await bob.get('tournament-archive').tap();
  await expectFinal(bob, winner);
  await bob.get('tournament-fixture').tap();
  await bob.get('game-history-review-move').expect.visible();
  expect(await s.read(gameHistoryReviewPosition, 'bob')).toBe(fen);
}, 120_000);
