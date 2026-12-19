import { expect, test } from 'bun:test';
import { pickGame } from '@libs/game-session-harness-ts/game-navigation';
import { actorPage } from '@libs/harness-ts/actor-page';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { nameEveryoneSeesOf } from '@libs/profile-harness-ts/profile-ui-reads';
import { joinViaLink, startSpace } from '@libs/spaces-harness-ts/space-actions';
import { readSpaceLink } from '@libs/spaces-harness-ts/spaces-ui-reads';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

async function register(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const link = present(await s.read(readSpaceLink, 'alice'), 'space link');
  await s.apply(pickGame, 'alice', 'chess');
  const alice = await s.read(actorUi, 'alice');
  await alice.get(Handles.gameChoice('tournaments')).tap();
  await alice.get('tournament-format-arena').tap();
  await alice.get('tournament-create').tap();
  await alice.get('tournament-registration').expect.visible();
  for (const guest of ['bob', 'carol']) {
    await s.apply(signInWithGoogle, guest);
    await s.apply(joinViaLink, guest, link);
    const ui = await s.read(actorUi, guest);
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
  await s.read(bringToFront, 'carol');
  const carol = await s.read(actorUi, 'carol');
  await carol.get('game-session-black-accept').tap();
  await carol.get('game-session-ready').tap();
  await s.read(bringToFront, 'alice');
  await alice.get('game-session-ready').tap();
  await alice.get('game-session-start').tap();
  await alice.get('game-session-board').expect.visible();
}, 120_000);
