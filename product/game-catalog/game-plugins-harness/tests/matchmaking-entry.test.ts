import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import {
  givenGameSpace,
  openFindingAnOpponent,
} from '@product/game-matchmaking-harness/opponent-seeking';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';
import { Handles } from '@product/test-ids-shared/handles';
import { actorPage } from '@product/test-world-harness/actor-page';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import {
  returnToTabs,
  signInWithGoogle,
  signOut,
} from '@product/test-world-harness/auth-actions';
import { setUpSpaceGame } from '@product/test-world-harness/game-tiles';
import { openAccount } from '@product/test-world-harness/shell-actions';
import { openConformanceHarness } from './conformance-world';

const enterTwice = scenarioAction({
  name: 'reopenConnectFourMatchmaking',
  act: async (world) => {
    const ui = await actorUi(world, 'alice');
    const page = await actorPage(world, 'alice');
    const refusals: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.textContent?.includes('Not available'))
            refusals.push('Not available');
          if (
            node instanceof HTMLElement &&
            (node.dataset['testid'] === 'multiplayer-access-denial' ||
              node.querySelector('[data-testid="multiplayer-access-denial"]'))
          )
            refusals.push('multiplayer-access-denial');
        }
      }
    });
    observer.observe(page, { childList: true, subtree: true });
    try {
      for (let entry = 0; entry < 2; entry++) {
        await ui.get(Handles.spaceMode('multiplayer')).tap();
        await setUpSpaceGame(world, ui, 'connect-four');
        await ui.get('multiplayer-find').expect.visible();
        await ui.get(Handles.navBack).tap();
        await ui.get(Handles.spaceMode('multiplayer')).expect.visible();
      }
      expect(refusals).toEqual([]);
    } finally {
      observer.disconnect();
    }
  },
});

// regression: connect-four-matchmaking-entry-denial
test('a signed-in host opens Connect Four matchmaking twice without a “Not available” denial', async () => {
  await using s = await openConformanceHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(givenGameSpace, 'alice');
  await s.apply(enterTwice);
}, 60_000);

const requireAccountToView = scenarioAction({
  name: 'requireAccountToViewMatchmaking',
  act: async (world) => {
    const policy = {
      ...DEFAULT_PERMISSION_POLICY,
      restrictions: {
        ...DEFAULT_PERMISSION_POLICY.restrictions,
        matchmaking: {
          when: { auth: 'anonymous' },
          deny: [PERMISSION.matchmakingView],
          reason: 'not_granted',
        },
      },
    };
    const at = new Date(world.harness.clock.now()).toISOString();
    await world.harness.serverSql.sqlClient.run(
      sql`INSERT INTO client_config (id, value, created_at, updated_at)
        VALUES ('permission_policy', ${JSON.stringify(policy)}, ${at}, ${at})
        ON CONFLICT (id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    );
  },
});

test('after sign out the new guest host sees the configured matchmaking denial', async () => {
  await using s = await openConformanceHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(requireAccountToView);
  await s.apply(givenGameSpace, 'alice');
  await s.apply(enterTwice);
  await s.apply(openAccount, 'alice');
  await s.apply(signOut, 'alice');
  await s.apply(returnToTabs, 'alice');
  await s.apply(givenGameSpace, 'alice');
  await s.apply(openFindingAnOpponent, 'alice', 'connect-four');
  await s.read(async (world) => {
    const ui = await actorUi(world, 'alice');
    await ui.get('multiplayer-access-denial').expect.visible();
    expect(await ui.get('multiplayer-access-denial').text()).toContain(
      'Not available'
    );
    expect(await ui.get('multiplayer-find').isVisible()).toBe(false);
  });
}, 60_000);
