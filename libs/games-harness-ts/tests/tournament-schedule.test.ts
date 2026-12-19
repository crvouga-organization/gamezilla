import { expect, test } from 'bun:test';
import { pickGame } from '@libs/game-session-harness-ts/game-navigation';
import { readGameSessionTime } from '@libs/game-session-harness-ts/game-session-clocks';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { bringToFront } from '@libs/harness-ts/observations';
import { joinViaLink, startSpace } from '@libs/spaces-harness-ts/space-actions';
import { readSpaceLink } from '@libs/spaces-harness-ts/spaces-ui-reads';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { controlIsEnabled } from '@pkgs/ui-testing-root-shared-ts/control-is-enabled';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

test('a Chess tournament accepts entrants but waits five minutes before the host can start and pair them', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const link = present(await s.read(readSpaceLink, 'alice'), 'space link');
  await s.apply(pickGame, 'alice', 'chess');
  const alice = await s.read(actorUi, 'alice');
  await alice.get(Handles.gameChoice('tournaments')).tap();
  await alice.get('tournament-delay-5').tap();
  const earliestStart = (await s.read(readGameSessionTime)) + 5 * 60_000;
  await alice.get('tournament-create').tap();
  await alice.get('tournament-registration').expect.visible();
  const schedule = alice.get('tournament-schedule');
  await schedule.expect.visible();
  const time = present(await schedule.text(), 'scheduled start');
  expect(time).toMatch(/\d{1,2}:\d{2}/);

  await s.apply(signInWithGoogle, 'bob');
  await s.apply(joinViaLink, 'bob', link);
  const bob = await s.read(actorUi, 'bob');
  await bob.get('tournament-schedule').expect.text(time);
  await bob.get('tournament-join').tap();
  await bob.get('tournament-leave').expect.visible();
  await s.read(bringToFront, 'alice');
  await alice
    .get('tournament-registration')
    .expect.text('2/', { exact: false });
  const start = alice.get('tournament-start');
  await s.advanceTime(
    earliestStart - (await s.read(readGameSessionTime)) - 1000
  );
  await start.expect.visible();
  expect(
    controlIsEnabled(
      await start.attribute('disabled'),
      await start.attribute('aria-disabled')
    )
  ).toBe(false);

  await s.advanceTime(1000);
  await start.wait('enabled');
  await start.tap();
  const pairing = alice.get('tournament-pairing');
  await pairing.expect.text('Invite players and set up game', { exact: false });
  await pairing.tap();
  await alice.get('game-session-ready').expect.visible();
  await s.read(bringToFront, 'bob');
  await bob.get('game-session-black-invitation').expect.visible();
}, 120_000);
