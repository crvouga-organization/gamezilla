import { test } from 'bun:test';
import { readGameSessionTime } from '@product/game-session-harness/game-session-clocks';
import { bringToFront } from '@product/test-world-harness/observations';
import { nameEveryoneSeesOf } from '@product/profile-harness/profile-ui-reads';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';
import { expectLeader, playArenaGame } from './tournament-chess';
import { openTournament } from './tournament-ui';

test('an Arena leader can pause, watch, resume the next game and stay ranked through archive', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const { deadline, winner } = await playArenaGame(s);
  const host = present(await s.read(nameEveryoneSeesOf, 'alice'), 'Alice');
  const next = `${winner} · ${host}`;
  const bob = await openTournament(s, 'bob');
  const pause = bob.get('tournament-arena-pause');
  const resume = bob.get('tournament-arena-resume');
  await bob.get('tournament-pairing').expect.text(next, { exact: false });
  await pause.expect.text('Pause pairings');
  await pause.tap();
  await resume.expect.text('Resume pairings');
  await pause.expect.hidden();
  await bob.get('tournament-pairing').expect.hidden();
  await expectLeader(bob, winner);

  const alice = await openTournament(s, 'alice');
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
