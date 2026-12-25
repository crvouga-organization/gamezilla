import { expect, test } from 'bun:test';
import { controlIsEnabled } from '@platform/ui-testing-shared/control-is-enabled';
import { readGameSessionTime } from '@product/game-session-harness/game-session-clocks';
import { bringToFront } from '@product/test-world-harness/observations';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';
import { hostTournament, joinTournamentSpace } from './tournament-ui';

test('a Chess tournament accepts entrants but waits five minutes before the host can start and pair them', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const { alice, link } = await hostTournament(s, 'chess');
  await alice.get('tournament-settings').tap();
  await alice.get('tournament-delay').tap();
  await alice.get('tournament-delay-5').tap();
  const earliestStart = (await s.read(readGameSessionTime)) + 5 * 60_000;
  await alice.get('tournament-create').tap();
  await alice.get('tournament-registration').expect.visible();
  const schedule = alice.get('tournament-schedule');
  await schedule.expect.visible();
  const time = present(await schedule.text(), 'scheduled start');
  expect(time).toMatch(/\d{1,2}:\d{2}/);

  const bob = await joinTournamentSpace(s, 'bob', link);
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
