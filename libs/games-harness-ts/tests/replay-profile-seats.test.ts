import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import { openGameHistoryRecord } from '@libs/game-session-harness-ts/game-history-review';
import { establishGameSession } from '@libs/game-session-harness-ts/game-session-lineup';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { configureGameSessionChoice } from '@libs/game-session-harness-ts/game-session-ui';
import { actorUi } from '@libs/harness-ts/actor-ui';
import {
  claimActorUsername,
  signInWithGoogle,
} from '@libs/harness-ts/auth-actions';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { actorUsername } from '@libs/harness-ts/run-scope';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { openConformanceHarness } from './conformance-world';

async function review(s: OpenHarness, minutes = 0) {
  await s.apply(configureGameSessionChoice, 'alice', { operation: 'resign' });
  const game = (await s.read(gameSessionView, 'alice')).current;
  expect(game?.status).toBe('completed');
  expect(game?.minutes).toBe(minutes);
  const ui = await s.read(actorUi, 'alice');
  await s.apply(openGameHistory, 'alice');
  await s.apply(openGameHistoryRecord, 'alice');
  if (await ui.get('companion-review-report').isVisible())
    await ui.key('escape');
  await ui.get('game-history-board').expect.visible();
  await ui.get('game-session-commands').tap();
  await ui.get('game-history-review-back-to-list').expect.visible();
  await ui.get('game-history-profile-white').expect.hidden();
  return ui;
}

test('untimed four-seat replay links each other human by name', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  for (const actor of ['bob', 'carol', 'dave']) {
    await s.apply(signInWithGoogle, actor);
    await s.apply(claimActorUsername, actor);
  }
  await s.apply(establishGameSession, 'quoridor-hill');
  const ui = await review(s);
  for (const [side, actor] of [
    ['black', 'bob'],
    ['red', 'carol'],
    ['blue', 'dave'],
  ] as const) {
    const link = ui.get('game-history-profile-' + side);
    const name = await s.read(actorUsername, actor);
    await link.expect.text(name, { exact: false });
  }
  await ui.get('game-history-profile-red').tap();
  const name = await s.read(actorUsername, 'carol');
  await ui.get(Handles.friendUserUsername).expect.text('@' + name);
}, 120_000);

test.each([
  { seat: 'bot', guests: false, minutes: 3 },
  { seat: 'local', guests: false, minutes: 0 },
  { seat: 'bob', guests: true, minutes: 0 },
])(
  'no replay profile shortcut against $seat with guests=$guests',
  async ({ seat, guests, minutes }) => {
    await using s = await openConformanceHarness({ mode: 'fast' });
    await s.apply(establishGameSession, 'chess', {
      second: seat,
      guests,
      ...(minutes ? { clock: { minutes, increment: 0 } } : {}),
    });
    const ui = await review(s, minutes);
    await ui.get('game-history-profile-black').expect.hidden();
  },
  120_000
);

test('only the replay menu shows the guest’s public profile to the signed-in host', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(establishGameSession, 'chess', { guests: true });
  const ui = await review(s);
  const guest = ui.get('game-history-profile-black');
  await guest.expect.visible();
  const label = await guest.text();
  await ui.get('game-history-review-back-to-list').tap();
  await guest.expect.hidden();
  await s.apply(openGameHistoryRecord, 'alice');
  await ui.get('game-session-commands').tap();
  await guest.expect.text(label ?? '');
  await guest.tap();
  const username = ui.get(Handles.friendUserUsername);
  await username.expect.visible();
  const name = await username.text();
  expect(name).toMatch(/^@.+/);
  expect(label).toBe('View profile · ' + name?.slice(1) + ' (Black)');
}, 120_000);
