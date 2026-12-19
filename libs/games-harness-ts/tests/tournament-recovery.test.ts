import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import { gameHistoryReviewPosition } from '@libs/game-session-harness-ts/game-history-review';
import { openGameSessions } from '@libs/game-session-harness-ts/game-navigation';
import {
  joinGameSessions,
  playRemainingGameSessionMoves,
} from '@libs/game-session-harness-ts/game-session-lineup';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { tournamentSize } from '@libs/game-session-shared-ts/space-tournament';
import { restartApp, restoreNetwork } from '@libs/harness-ts/actions';
import { actorPage } from '@libs/harness-ts/actor-page';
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

async function openTournament(s: OpenHarness, actor: string) {
  await s.read(bringToFront, actor);
  await s.apply(openGameHistory, actor);
  const ui = await s.read(actorUi, actor);
  await ui.get('game-history-tournaments').tap();
  return ui;
}

async function restartEntrant(s: OpenHarness, link: string) {
  await s.apply(restartApp, 'bob');
  await s.apply(reopenSpaceLink, 'bob', link);
  return openTournament(s, 'bob');
}

async function registerPlayers(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const link = present(await s.read(readSpaceLink, 'alice'), 'space link');
  await s.apply(openGameSessions, 'alice', 'chess');
  await s.apply(joinGameSessions, 'chess', 'alice', 'bob');
  await s.apply(joinGameSessions, 'chess', 'alice', 'carol');
  const alice = await openTournament(s, 'alice');
  await alice.get('tournament-create').tap();
  for (const actor of ['bob', 'carol']) {
    const ui = await openTournament(s, actor);
    await ui.get('tournament-join').tap();
    await ui.get('tournament-leave').expect.visible();
  }
  return link;
}

async function playFirstFixture(s: OpenHarness) {
  await s.read(bringToFront, 'alice');
  const alice = await s.read(actorUi, 'alice');
  await alice.get('tournament-start').tap();
  await alice.get('tournament-pairing').tap();
  await s.read(bringToFront, 'bob');
  const bob = await s.read(actorUi, 'bob');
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
  const game = present(
    (await s.read(gameSessionView, 'bob')).current,
    'fixture'
  );
  expect(game.tournamentId).toBeDefined();
  expect(game.outcome).toBe('black wins by checkmate');
  return game;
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

  const game = await playFirstFixture(s);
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
