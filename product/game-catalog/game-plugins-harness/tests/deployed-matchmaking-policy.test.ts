import { expect, test } from 'bun:test';
import { decide } from '@platform/policy-shared/decision';
import { resolveSubject } from '@platform/policy-shared/resolve';
import sql from '@platform/sql-shared/sql';
import { pairGameOpponents } from '@product/game-matchmaking-harness/multiplayer-fixtures';
import { requestGameOpponent } from '@product/game-matchmaking-harness/multiplayer-search-ui';
import {
  givenGameSpace,
  openFindingAnOpponent,
} from '@product/game-matchmaking-harness/opponent-seeking';
import { publishDeploymentPolicy } from '@product/permissions-server/publish-deployment-policy';
import { decideMatchedGameAllowance } from '@product/permissions-shared/matched-game-allowance';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { permissionPolicyForAdmins } from '@product/permissions-shared/permission-policy';
import { readPermissionPolicy } from '@product/permissions-shared/read-access';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

const prior = {
  version: '2026-10-23.1',
  roles: {
    'identity:account': {
      when: { auth: 'verified', entitlement: 'none' },
      permissions: ['matchmaking:use'],
      quotas: { 'puzzle.rated.solve': { limit: null, window: 'day' } },
    },
  },
};
const facts = { auth: 'verified', entitlement: 'none' } as const;
const upgrade = scenarioAction({
  name: 'deployWithPriorMatchmakingPolicy',
  act: async ({ harness }) => {
    const db = harness.serverSql.sqlClient;
    const at = new Date(harness.clock.now()).toISOString();
    await db.run(sql`INSERT INTO client_config (id, value, created_at, updated_at)
      VALUES ('permission_policy', ${JSON.stringify(prior)}, ${at}, ${at})
      ON CONFLICT (id) DO UPDATE SET value = excluded.value`);
    const old = await readPermissionPolicy(db);
    const subject = resolveSubject(old, facts);
    expect(decide(old, subject, PERMISSION.matchmakingUse).allowed).toBe(true);
    expect(
      decideMatchedGameAllowance(old, subject, {
        nowMs: harness.clock.now(),
        startedAt: [],
      })
    ).toMatchObject({
      allowed: false,
      reason: 'not_granted',
      policyVersion: prior.version,
    });
    await publishDeploymentPolicy(
      db,
      harness.clock,
      present(harness.server.events, 'harness.server.events'),
      permissionPolicyForAdmins(['staff'])
    );
    const current = await readPermissionPolicy(db);
    for (const accountId of ['player', 'staff']) {
      const account = resolveSubject(current, { ...facts, accountId });
      expect(decide(current, account, PERMISSION.adminAccess).allowed).toBe(
        accountId === 'staff'
      );
    }
  },
});

// regression: deployed-matchmaking-policy-stale
test.each(['battleship', 'connect-four', 'quoridor'])(
  'two signed-in people reach the same %s board after upgrading the deployment policy',
  async (game) => {
    await using s = await openConformanceHarness();
    for (const person of ['alice', 'bob']) {
      await s.apply(signInWithGoogle, person);
      await s.apply(givenGameSpace, person);
      await s.apply(openFindingAnOpponent, person, game);
    }
    await s.apply(upgrade);
    for (const person of ['alice', 'bob']) {
      await s.apply(requestGameOpponent, person, '5+0');
      await s.advanceTime(1);
    }
    await s.apply(pairGameOpponents);
    const ids = [];
    for (const person of ['alice', 'bob']) {
      const id = await s.until(
        async (world) => {
          const board = (await actorUi(world, person)).get('multiplayer-game');
          return (await board.isVisible())
            ? board.attribute('data-game-id')
            : null;
        },
        { pred: (value) => Boolean(value) }
      );
      ids.push(id);
    }
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBe(ids[0]);
  },
  60_000
);
