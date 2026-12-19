import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import { openGameSessions } from '@libs/game-session-harness-ts/game-navigation';
import { joinGameSessions } from '@libs/game-session-harness-ts/game-session-lineup';
import { makeGameSessionMove } from '@libs/game-session-harness-ts/game-session-moves';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { actorPage } from '@libs/harness-ts/actor-page';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { nameEveryoneSeesOf } from '@libs/profile-harness-ts/profile-ui-reads';
import { startSpace } from '@libs/spaces-harness-ts/space-actions';
import { controlIsEnabled } from '@pkgs/ui-testing-root-shared-ts/control-is-enabled';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

const host = 'alice';
const guests = ['bob', 'carol', 'dave'];

async function openTournament(s: OpenHarness, actor: string) {
  await s.read(bringToFront, actor);
  await s.apply(openGameHistory, actor);
  const ui = await s.read(actorUi, actor);
  await ui.get('game-history-tournaments').tap();
  return ui;
}

async function register(s: OpenHarness) {
  await s.apply(signInWithGoogle, host);
  await s.apply(startSpace, host);
  await s.apply(openGameSessions, host, 'chess');
  for (const actor of guests)
    await s.apply(joinGameSessions, 'chess', host, actor);
  const actors = new Map<string, string>();
  for (const actor of [host, ...guests])
    actors.set((await s.read(gameSessionView, actor)).myId, actor);
  const alice = await openTournament(s, host);
  await alice.get('tournament-format-swiss').tap();
  await alice.get('tournament-create').tap();
  const start = alice.get('tournament-start');
  for (const actor of guests) {
    const ui = await openTournament(s, actor);
    await ui.get('tournament-join').tap();
    await ui.get('tournament-leave').expect.visible();
    await s.read(bringToFront, host);
    if (actor === 'carol') {
      await start.expect.visible();
      expect(
        controlIsEnabled(
          await start.attribute('disabled'),
          await start.attribute('aria-disabled')
        )
      ).toBe(false);
    }
  }
  await start.wait('enabled');
  await start.tap();
  return actors;
}

async function pairings(s: OpenHarness, round: number) {
  const alice = await s.read(actorUi, host);
  await alice
    .get('tournament-round')
    .expect.text(`Round ${round} of 3`, { exact: false });
  const page = await s.read(actorPage, host);
  return Array.from(
    page.querySelectorAll(
      '[data-actor="alice"] [data-testid="tournament-pairing"]'
    ),
    (row) => row.textContent
  );
}

async function playPair(s: OpenHarness, actors: ReadonlyMap<string, string>) {
  const alice = await s.read(actorUi, host);
  await alice.get('tournament-pairing').tap();
  const game = present(
    (await s.read(gameSessionView, host)).current,
    'paired table'
  );
  expect(game.status).toBe('configuring');
  const white = present(actors.get(game.white.person), 'White');
  const black = present(actors.get(game.black.person), 'Black');
  for (const side of ['white', 'black'] as const) {
    const actor = side === 'white' ? white : black;
    if (actor === host) continue;
    await s.read(bringToFront, actor);
    const ui = await s.read(actorUi, actor);
    await ui.get(`game-session-${side}-accept`).tap();
  }
  for (const actor of [white, black]) {
    if (actor === host) continue;
    await s.read(bringToFront, actor);
    const ui = await s.read(actorUi, actor);
    await ui.get('game-session-ready').tap();
  }
  await s.read(bringToFront, host);
  if (white === host || black === host)
    await alice.get('game-session-ready').tap();
  else await alice.get('game-session-host-starts').expect.hidden();
  await alice.get('game-session-start').tap();
  await alice.get('game-session-board').expect.visible();
  const mate = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
  for (const [ply, action] of mate.entries()) {
    const actor = ply % 2 === 0 ? white : black;
    expect((await s.read(gameSessionView, actor)).gates['move']).toBe(true);
    await s.apply(makeGameSessionMove, actor, 'chess', action);
  }
  const result = present(
    (await s.read(gameSessionView, host)).current,
    'result'
  );
  expect(result.id).toBe(game.id);
  expect(result.tournamentId).toBeDefined();
  expect(result.outcome).toBe('black wins by checkmate');
  await openTournament(s, host);
  return { white, black };
}

test('four Chess players finish both Swiss games before winners and losers pair in round two', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const actors = await register(s);
  expect(await pairings(s, 1)).toHaveLength(2);
  const first = await playPair(s, actors);
  expect(await pairings(s, 1)).toHaveLength(1);
  const second = await playPair(s, actors);
  expect(
    new Set([first.white, first.black, second.white, second.black])
  ).toEqual(new Set([host, ...guests]));
  const next = await pairings(s, 2);
  expect(next).toHaveLength(2);
  for (const side of ['white', 'black'] as const) {
    const a = present(await s.read(nameEveryoneSeesOf, first[side]), side);
    const b = present(await s.read(nameEveryoneSeesOf, second[side]), side);
    expect(next.some((row) => row?.includes(a) && row.includes(b))).toBe(true);
  }
}, 120_000);
