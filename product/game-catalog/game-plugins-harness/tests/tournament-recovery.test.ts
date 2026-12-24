import { expect, test } from 'bun:test';
import { gameHistoryReviewPosition } from '@product/game-session-harness/game-history-review';
import { tournamentSize } from '@product/game-session-shared/space-tournament';
import { restoreNetwork } from '@product/test-world-harness/actions';
import { actorPage } from '@product/test-world-harness/actor-page';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { bringToFront } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { cutConnection } from '@product/test-world-harness/platform';
import { nameEveryoneSeesOf } from '@product/profile-harness/profile-ui-reads';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';
import { openChessSpace, playFirstFixture } from './tournament-chess';
import { openTournament, restartEntrant } from './tournament-ui';

async function registerPlayers(s: OpenHarness) {
  const link = await openChessSpace(s, ['bob', 'carol']);
  const alice = await openTournament(s, 'alice');
  await alice.get('tournament-create').tap();
  for (const actor of ['bob', 'carol']) {
    const ui = await openTournament(s, actor);
    await ui.get('tournament-join').tap();
    await ui.get('tournament-leave').expect.visible();
  }
  return link;
}

async function expectResult(
  s: OpenHarness,
  names: { alice: string; bob: string; carol: string }
) {
  const ui = await s.read(actorUi, 'bob');
  const page = await s.read(actorPage, 'bob');
  const rows = (id: string) =>
    page.querySelectorAll(`[data-actor="bob"] [data-testid="${id}"]`);
  const standings = Array.from(
    rows('tournament-standing'),
    (row) => row.textContent
  );
  expect(standings).toHaveLength(3);
  for (const [name, games] of [
    [names.alice, '1 game'],
    [names.carol, '0 games'],
  ] as const) {
    const row = standings.find((text) => text?.includes(`#2 · ${name}`));
    expect(row).toContain(games);
    expect(row).toContain('0 points');
  }
  expect(rows('tournament-pairing')).toHaveLength(2);
  expect(rows('tournament-fixture')).toHaveLength(1);
  const leader = ui.get('tournament-standing');
  await leader.expect.text(`#1 · ${names.bob} · You`, { exact: false });
  await leader.expect.text('1 game', { exact: false });
  await leader.expect.text('3 points', { exact: false });
  await ui
    .get('tournament-fixture')
    .expect.text(`Won by ${names.bob}`, { exact: false });
}

test('a Chess entrant recovers registration and a single archived result across restarts and an offline close', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const link = await registerPlayers(s);
  const names = {
    alice: present(await s.read(nameEveryoneSeesOf, 'alice'), 'Alice’s name'),
    bob: present(await s.read(nameEveryoneSeesOf, 'bob'), 'Bob’s name'),
    carol: present(await s.read(nameEveryoneSeesOf, 'carol'), 'Carol’s name'),
  };
  const registered = await restartEntrant(s, link);
  await registered
    .get('tournament-registration')
    .expect.text(`3/${tournamentSize(2).max}`, { exact: false });
  await registered.get('tournament-leave').expect.visible();
  await registered.get('tournament-join').expect.hidden();

  await s.read(bringToFront, 'alice');
  const host = await s.read(actorUi, 'alice');
  await host.get('tournament-start').tap();
  const game = await playFirstFixture(s, host);
  const alice = await openTournament(s, 'alice');
  const bob = await restartEntrant(s, link);
  await bob.get('tournament-status').expect.text('In progress · 1/3');
  await expectResult(s, names);
  await cutConnection({ s }, 'bob');
  await bob
    .get('tournament-feedback')
    .expect.text('Reconnect to update this tournament.');
  await s.read(bringToFront, 'alice');
  await alice.get('tournament-close').tap();
  await alice.get('tournament-confirm').tap();
  await alice.get('tournament-archive').expect.visible();
  await s.read(bringToFront, 'bob');
  await bob.get('tournament-archive').expect.hidden();
  await s.apply(restoreNetwork);
  await bob.get('tournament-archive').tap();
  await bob.get('tournament-status').expect.text('Ended early · 1/3');
  await expectResult(s, names);

  const restored = await restartEntrant(s, link);
  await restored.get('tournament-archive').tap();
  await restored.get('tournament-status').expect.text('Ended early · 1/3');
  await expectResult(s, names);
  await restored.get('tournament-fixture').tap();
  await restored.get('game-history-review-move').expect.visible();
  expect(await s.read(gameHistoryReviewPosition, 'bob')).toBe(game.fen);
}, 120_000);
