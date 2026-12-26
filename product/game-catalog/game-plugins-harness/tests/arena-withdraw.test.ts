import { expect, test } from 'bun:test';
import { nameEveryoneSeesOf } from '@product/profile-harness/profile-ui-reads';
import { actorPage } from '@product/test-world-harness/actor-page';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { bringToFront } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';
import {
  acceptAndStart,
  hostTournament,
  joinTournamentSpace,
} from './tournament-ui';

async function register(s: OpenHarness) {
  const { alice, link } = await hostTournament(s, 'chess');
  await alice.get('tournament-format').tap();
  await alice.get('tournament-format-arena').tap();
  await alice.get('tournament-create').tap();
  await alice.get('tournament-registration').expect.visible();
  for (const guest of ['bob', 'carol']) {
    const ui = await joinTournamentSpace(s, guest, link);
    await ui.get('tournament-join').tap();
    await ui.get('tournament-leave').expect.visible();
    await ui.get('tournament-arena-withdraw').expect.hidden();
  }
  const aliceName = present(await s.read(nameEveryoneSeesOf, 'alice'), 'Alice');
  const bobName = present(await s.read(nameEveryoneSeesOf, 'bob'), 'Bob');
  const carolName = present(await s.read(nameEveryoneSeesOf, 'carol'), 'Carol');
  await s.read(bringToFront, 'alice');
  await alice
    .get('tournament-registration')
    .expect.text(carolName, { exact: false });
  await alice.get('tournament-start').tap();
  const initial = aliceName + ' · ' + bobName;
  await alice.get('tournament-pairing').expect.text(initial, { exact: false });
  return { alice, initial, bobName, next: aliceName + ' · ' + carolName };
}

test('an Arena entrant can stay or withdraw while the other two play and all three keep their standings', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const { alice, initial, bobName, next } = await register(s);
  await s.read(bringToFront, 'bob');
  const bob = await s.read(actorUi, 'bob');
  const withdraw = bob.get('tournament-arena-withdraw');
  const confirm = bob.get('tournament-arena-confirm');
  await bob.get('tournament-close').expect.hidden();
  await withdraw.tap();
  await confirm.expect.visible();
  await bob.get('tournament-arena-stay').tap();
  await confirm.expect.hidden();
  await bob.get('tournament-pairing').expect.text(initial, { exact: false });

  await withdraw.tap();
  await confirm.tap();
  await bob.get('tournament-pairing').expect.text(next, { exact: false });
  await withdraw.expect.hidden();
  await confirm.expect.hidden();
  await bob.get('tournament-join').expect.hidden();
  await bob.get('tournament-leave').expect.hidden();
  const page = await s.read(actorPage, 'bob');
  const standings = Array.from(
    page.querySelectorAll(
      '[data-actor="bob"] [data-testid="tournament-standing"]'
    ),
    (row) => row.textContent
  );
  expect(standings).toHaveLength(3);
  expect(standings.filter((row) => row?.includes('Withdrawn'))).toHaveLength(1);
  expect(standings.find((row) => row?.includes(bobName))).toContain(
    'Withdrawn'
  );

  await s.read(bringToFront, 'alice');
  const pairing = alice.get('tournament-pairing');
  await pairing.expect.text(next, { exact: false });
  await pairing.tap();
  await acceptAndStart(s, 'carol');
}, 120_000);
