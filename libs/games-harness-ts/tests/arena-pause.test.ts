import { test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import { openGameSessions } from '@libs/game-session-harness-ts/game-navigation';
import { readGameSessionTime } from '@libs/game-session-harness-ts/game-session-clocks';
import {
  joinGameSessions,
  playRemainingGameSessionMoves,
} from '@libs/game-session-harness-ts/game-session-lineup';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { nameEveryoneSeesOf } from '@libs/profile-harness-ts/profile-ui-reads';
import { startSpace } from '@libs/spaces-harness-ts/space-actions';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

async function tournaments(s: OpenHarness, actor: string) {
  await s.read(bringToFront, actor);
  await s.apply(openGameHistory, actor);
  const ui = await s.read(actorUi, actor);
  await ui.get('game-history-tournaments').tap();
  return ui;
}

async function playFirstGame(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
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
  await bob.get('tournament-arena-pause').expect.hidden();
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
  return deadline;
}

async function expectLeader(
  ui: Awaited<ReturnType<typeof actorUi>>,
  name: string
) {
  const leader = ui.get('tournament-standing');
  await leader.expect.text(`#1 · ${name}`, { exact: false });
  await leader.expect.text('3 points', { exact: false });
  await ui
    .get('tournament-fixture')
    .expect.text(`Won by ${name}`, { exact: false });
}

test('an Arena leader can pause, watch, resume the next game and stay ranked through archive', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const deadline = await playFirstGame(s);
  const winner = present(await s.read(nameEveryoneSeesOf, 'bob'), 'Bob');
  const host = present(await s.read(nameEveryoneSeesOf, 'alice'), 'Alice');
  const next = `${winner} · ${host}`;
  const bob = await tournaments(s, 'bob');
  const pause = bob.get('tournament-arena-pause');
  const resume = bob.get('tournament-arena-resume');
  await bob.get('tournament-pairing').expect.text(next, { exact: false });
  await pause.expect.text('Pause pairings');
  await pause.tap();
  await resume.expect.text('Resume pairings');
  await pause.expect.hidden();
  await bob.get('tournament-pairing').expect.hidden();
  await expectLeader(bob, winner);

  const alice = await tournaments(s, 'alice');
  const pairing = alice.get('tournament-pairing');
  await pairing.expect.hidden();
  await alice.get('tournament-close').expect.text('End tournament early');
  await expectLeader(alice, winner);
  await alice
    .get('tournament-standing')
    .expect.text('Pairings paused', { exact: false });
  await s.read(bringToFront, 'bob');
  await resume.tap();
  await pause.expect.visible();
  await resume.expect.hidden();
  await expectLeader(bob, winner);
  await s.read(bringToFront, 'alice');
  await pairing.expect.text(next, { exact: false });
  await pairing.wait('enabled');

  await s.read(bringToFront, 'bob');
  await pause.tap();
  await resume.expect.visible();
  await s.advanceTime(deadline - (await s.read(readGameSessionTime)));
  await resume.expect.hidden();
  await pause.expect.hidden();
  await s.read(bringToFront, 'alice');
  await alice.get('tournament-close').expect.text('Archive tournament');
  await alice.get('tournament-close').tap();
  await alice.get('tournament-confirm').tap();
  await alice.get('tournament-archive').expect.visible();
  await s.read(bringToFront, 'bob');
  await bob.get('tournament-archive').tap();
  await expectLeader(bob, winner);
  await resume.expect.hidden();
  await pause.expect.hidden();
  await bob.get('tournament-pairing').expect.hidden();
}, 120_000);
