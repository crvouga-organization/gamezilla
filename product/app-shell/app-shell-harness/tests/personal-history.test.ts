import '@product/test-world-harness/preload';

import { test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import { openSpacesTab } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import {
  actorLocalSql,
  deviceMemberIdOf,
} from '@product/test-world-harness/identity';
import { openHarness } from './open-app-harness';

test('Search opens my games and filters a finished match by game and result', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 2 });
  const actor = 'alice';
  await s.apply(signInWithGoogle, actor);
  await s.apply(openSpacesTab, actor);
  const ui = await s.read(actorUi, actor);
  const member = present(
    await s.read(deviceMemberIdOf, actor),
    'signed-in player'
  );
  const local = present(await s.read(actorLocalSql, actor), 'device database');
  const h = await s.read((world) => world.harness);
  const date = new Date(h.clock.now()).toISOString();
  await local.run(sql`INSERT INTO chess_multiplayer_games
    (id,white_id,black_id,outcome,reason,time_control,pgn,updated_at,created_at)
    VALUES (${h.server.createId()},${member},${h.server.createId()},'white','resignation','5+0','1. e4 e5',${date},${date})`);
  await ui.get(Handles.tabSearch).tap();
  await ui.get('open-personal-history').tap();
  const result = ui.get('personal-result');
  await result.expect.visible({ timeoutMs: 4000 });
  const search = ui.get('personal-search');
  await search.input('chess lost');
  await result.expect.hidden({ timeoutMs: 4000 });
  await search.clear();
  await search.input('chess won');
  await result.expect.visible({ timeoutMs: 4000 });
}, 60_000);
