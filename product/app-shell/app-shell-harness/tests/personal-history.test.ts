import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import {
  openProfileAddress,
  profileAddress,
} from '@product/profile-harness/profile-direct-open';
import { openSpacesTab } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import {
  accountIdOf,
  actorLocalSql,
  deviceMemberIdOf,
} from '@product/test-world-harness/identity';
import { openHarness } from './open-app-harness';

async function finishChessGame(
  s: Awaited<ReturnType<typeof openHarness>>,
  actor: string
) {
  const member = present(await s.read(deviceMemberIdOf, actor), 'player');
  const local = present(await s.read(actorLocalSql, actor), 'device database');
  const h = await s.read((world) => world.harness);
  const date = new Date(h.clock.now()).toISOString();
  await local.run(sql`INSERT INTO chess_multiplayer_games
    (id,white_id,black_id,outcome,reason,time_control,pgn,fen,updated_at,created_at)
    VALUES (${h.server.createId()},${member},${h.server.createId()},'white','resignation','5+0','1. e4 e5','rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',${date},${date})`);
}

for (const player of ['guest', 'signed-in player']) {
  test(`a ${player} can filter their games from Profile and go back to Matches`, async () => {
    await using s = await openHarness({ mode: 'fast', seed: 2 });
    const actor = 'alice';
    if (player === 'signed-in player') await s.apply(signInWithGoogle, actor);
    await s.apply(openSpacesTab, actor);
    await finishChessGame(s, actor);
    const ui = await s.read(actorUi, actor);
    const matches = ui.get('profile-tabs-matches');
    const history = ui.get('open-personal-history');
    await ui.get(Handles.tabProfile).tap();
    await matches.expect.visible();
    await history.expect.hidden();
    await matches.tap();
    await history.expect.text('My games and stats');
    expect(await history.attribute('href')).toBe('/profile/games');
    await history.tap();

    const result = ui.get('personal-result');
    await result.expect.visible({ timeoutMs: 4000 });
    await matches.expect.hidden();
    const stats = ui.get('personal-group');
    await stats.expect.hidden();
    await ui.get('personal-compare').tap();
    await stats.expect.text('1 win', { exact: false });
    await stats.tap();
    await ui.get('personal-show-games').tap();
    await ui.get('personal-clear-group').expect.visible();
    const search = ui.get('personal-search');
    await search.input('chess lost');
    await result.expect.hidden({ timeoutMs: 4000 });
    await search.clear();
    await search.input('chess won');
    await result.expect.visible({ timeoutMs: 4000 });
    await result.tap();
    await ui.get('personal-final-board').expect.visible({ timeoutMs: 4000 });
    await ui.get('personal-result-close').tap();
    await result.expect.visible();
    await ui.get('personal-clear-group').expect.visible();
    expect(await s.read(profileAddress, actor)).toBe('/profile/games');
    await ui.get(Handles.navBack).tap();
    await history.expect.visible();
    await search.expect.hidden();
    expect(await matches.attribute('aria-selected')).toBe('true');
    expect(await s.read(profileAddress, actor)).toBe('/profile');
  }, 60_000);
}

test('another player’s Matches never offers my personal history', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 2 });
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(signInWithGoogle, 'alice');
  const bob = present(await s.read(accountIdOf, 'bob'), 'second player');
  await s.apply(openProfileAddress, 'alice', `/profile/user/${bob}`);
  const ui = await s.read(actorUi, 'alice');
  await ui.get('profile-tabs-matches').tap();
  await ui.get('profile-match-activity-empty').expect.visible();
  await ui.get('open-personal-history').expect.hidden();
}, 60_000);

test('Back from a directly opened history leads to Matches', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 2 });
  await s.apply(openProfileAddress, 'alice', '/profile/games');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('personal-search').expect.visible();
  await ui.get(Handles.navBack).tap();
  await ui.get('open-personal-history').expect.visible();
  expect(await ui.get('profile-tabs-matches').attribute('aria-selected')).toBe(
    'true'
  );
}, 60_000);
