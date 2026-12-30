import { describe, expect, test } from 'bun:test';
import { generateCases } from '@platform/dmn-shared/cases';
import { compareLayer } from '@platform/dmn-shared/compare';
import type { DmnDecision } from '@platform/dmn-shared/model';
import type { DecisionLayer } from '@platform/dmn-shared/registry';
import { definePolicy, type RoleSpec } from '@platform/policy-shared/policy';
import sql from '@platform/sql-shared/sql';
import {
  accessApplicationLayer,
  dailyPuzzleLimitApplicationLayer,
  hostingLimitApplicationLayer,
  spaceRolesApplicationLayer,
} from '@product/permissions-harness/application';
import { clientGatingLayer } from '@product/permissions-harness/client';
import {
  accessClientLayer,
  dailyPuzzleLimitClientLayer,
} from '@product/permissions-harness/client-layers';
import { authorizeAppMutation } from '@product/permissions-shared/authorize-app-mutation';
import {
  type AppLimit,
  type AppPolicyKey,
  PERMISSION,
  ROLE,
} from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';
import {
  queryGuardOperation,
  routeGuardOperation,
} from '@product/permissions-shared/server';
import {
  accessServerLayer,
  dailyPuzzleLimitServerLayer,
} from '@product/permissions-shared/server-layers';
import type { AppPolicy } from '@product/permissions-shared/world';

import { billingSubscriptionsFixture } from './billing-fixture';
import { decisionAt } from './specs';

const TABLES = [billingSubscriptionsFixture];
const ACCESS = ['billing/access.dmn', 'access'] as const;
const SPACE_ROLES = ['spaces/space-roles.dmn', 'space-roles'] as const;
const HOSTING = ['spaces/hosting-limit.dmn', 'hosting-limit'] as const;
const DAILY = ['play/daily-puzzle-limit.dmn', 'daily-puzzle-limit'] as const;

type Table = readonly [string, string];

async function mismatches(
  table: Table,
  layer: DecisionLayer
): Promise<{
  readonly checked: number;
  readonly mismatched: number;
  readonly reasons: readonly string[];
}> {
  const decision: DmnDecision = await decisionAt(...table);
  const result = await compareLayer({
    decision,
    cases: generateCases(decision),
    layer,
  });
  return {
    checked: result.checked,
    mismatched: result.mismatches.length,
    reasons: result.mismatches.map((m) => m.reason),
  };
}

type Spec = RoleSpec<AppPolicyKey, AppLimit>;

function changeRole(role: string, change: (spec: Spec) => Spec): AppPolicy {
  const spec = DEFAULT_PERMISSION_POLICY.roles[role];
  if (spec === undefined) throw new Error(`no role ${role}`);
  return definePolicy<AppPolicyKey, AppLimit>({
    ...DEFAULT_PERMISSION_POLICY,
    version: 'mutated',
    roles: { ...DEFAULT_PERMISSION_POLICY.roles, [role]: change(spec) },
  });
}

function withoutPermission(key: string): (spec: Spec) => Spec {
  return (spec) => ({
    ...spec,
    permissions: (spec.permissions ?? []).filter((k) => k !== key),
  });
}

const UNGOVERNED = {
  subscribe: 'the checkout route lives in billing',
  'use the billing portal': 'the portal route lives in billing',
  'see the subscription offer': 'no server boundary: the plans are app data',
};

const ROUTES = {
  'get notifications': routeGuardOperation(PERMISSION.notificationsReceive),
  'wait for a match': routeGuardOperation(PERMISSION.matchmakingUse),
  'see their matchmaking wait': queryGuardOperation(PERMISSION.matchmakingView),
  'stop waiting for a match': routeGuardOperation(PERMISSION.matchmakingStop),
  'change their matchmaking range': routeGuardOperation(
    PERMISSION.matchmakingChangeRange
  ),
  'use people search': queryGuardOperation(PERMISSION.peopleSearch),
};

describe('the shipped permission system agrees with every table', () => {
  test('application decisions', async () => {
    for (const [table, layer] of [
      [ACCESS, accessApplicationLayer()],
      [SPACE_ROLES, spaceRolesApplicationLayer()],
      [HOSTING, hostingLimitApplicationLayer()],
      [DAILY, dailyPuzzleLimitApplicationLayer()],
    ] as const) {
      const result = await mismatches(table, layer);
      expect({ table: table[1], ...result }).toMatchObject({
        table: table[1],
        mismatched: 0,
      });
      expect(result.checked).toBeGreaterThan(0);
    }
  });

  test('server enforcement', async () => {
    const access = await mismatches(
      ACCESS,
      accessServerLayer({
        tables: TABLES,
        routes: ROUTES,
        ungoverned: UNGOVERNED,
      })
    );
    const daily = await mismatches(
      DAILY,
      dailyPuzzleLimitServerLayer({ tables: TABLES })
    );
    expect([access.mismatched, daily.mismatched]).toEqual([0, 0]);
    expect(access.checked).toBeGreaterThan(0);
    expect(daily.checked).toBeGreaterThan(0);
  });

  test('client gating', async () => {
    const access = await mismatches(
      ACCESS,
      accessClientLayer({ tables: TABLES })
    );
    const daily = await mismatches(
      DAILY,
      dailyPuzzleLimitClientLayer({ tables: TABLES })
    );
    expect([access.mismatched, daily.mismatched]).toEqual([0, 0]);
    const capabilities = 18;
    const accountStates = 3;
    const billingStates = 2;
    expect(access.checked).toBe(capabilities * accountStates * billingStates);
    expect(daily.checked).toBe(54);
  });
});

describe('seeded faults: a changed permission', () => {
  test('an inverted permission: guests may no longer join a space', async () => {
    const policy = changeRole(
      ROLE.guest,
      withoutPermission(PERMISSION.spacesJoin)
    );
    const application = await mismatches(
      ACCESS,
      accessApplicationLayer(policy)
    );
    const server = await mismatches(
      ACCESS,
      accessServerLayer({
        tables: TABLES,
        routes: ROUTES,
        ungoverned: UNGOVERNED,
        policy,
      })
    );
    const client = await mismatches(
      ACCESS,
      accessClientLayer({ tables: TABLES, policy })
    );
    expect(application.mismatched).toBeGreaterThan(0);
    expect(server.mismatched).toBeGreaterThan(0);
    expect(client.mismatched).toBeGreaterThan(0);
  });
});

describe('seeded faults: a changed quota or limit', () => {
  test('a guest is incorrectly limited to 21 rated puzzles', async () => {
    const policy = changeRole(ROLE.guest, (spec) => ({
      ...spec,
      quotas: {
        'puzzle.rated.solve': {
          limit: 21,
          window: 'day',
          resetBoundary: 'utcMidnight',
        },
      },
    }));
    const application = await mismatches(
      DAILY,
      dailyPuzzleLimitApplicationLayer(policy)
    );
    const server = await mismatches(
      DAILY,
      dailyPuzzleLimitServerLayer({ tables: TABLES, policy })
    );
    const client = await mismatches(
      DAILY,
      dailyPuzzleLimitClientLayer({ tables: TABLES, policy })
    );
    expect(application.mismatched).toBeGreaterThan(0);
    expect(server.mismatched).toBeGreaterThan(0);
    expect(client.mismatched).toBeGreaterThan(0);
  });

  test('an account without a subscription is incorrectly limited to two open spaces', async () => {
    const twoSpaces = (spec: Spec): Spec => ({
      ...spec,
      limits: { 'spaces:hosted': 2 },
    });
    const policy = changeRole(ROLE.account, twoSpaces);
    const result = await mismatches(
      HOSTING,
      hostingLimitApplicationLayer(policy)
    );
    expect(result.mismatched).toBeGreaterThan(0);
  });
});

describe('seeded faults: the server', () => {
  test('server enforcement removed: the replay authorizes everything', async () => {
    const result = await mismatches(
      ACCESS,
      accessServerLayer({
        tables: TABLES,
        routes: ROUTES,
        ungoverned: UNGOVERNED,
        guard: () => Promise.resolve(),
      })
    );
    expect(result.mismatched).toBeGreaterThan(0);
  });

  test('a refusal that leaves rows behind: the replay writes, then refuses', async () => {
    const result = await mismatches(
      ACCESS,
      accessServerLayer({
        tables: TABLES,
        routes: ROUTES,
        ungoverned: UNGOVERNED,
        guard: async ({ tx, env, ...rest }) => {
          await tx.run(sql`
            INSERT INTO permissions_quota_ledger (
              id, owner_id, quota, idempotency_key, amount, consumed_at,
              policy_version, created_at, updated_at, deleted_at
            ) VALUES (
              ${env.createId()}, ${env.actorId}, 'leftover', ${env.createId()},
              1, '2026-09-19T12:00:00.000Z', 'v', '2026-09-19T12:00:00.000Z',
              '2026-09-19T12:00:00.000Z', NULL
            )
          `);
          await authorizeAppMutation({ tx, env, ...rest });
        },
      })
    );
    expect(result.mismatched).toBeGreaterThan(0);
    expect(new Set(result.reasons)).toEqual(
      new Set(['the layer threw: the refused operation changed stored rows'])
    );
  });
});

describe('seeded faults: the client', () => {
  test('client gating catches both unintended grants and unintended limits', async () => {
    const alwaysShown = clientGatingLayer({
      tables: TABLES,
      probe: () => () => ({ answer: 'yes' }),
    });
    const alwaysHidden = clientGatingLayer({
      tables: TABLES,
      probe: () => () => ({ answer: 'no' }),
    });
    for (const [table, broken] of [
      [ACCESS, alwaysShown],
      [SPACE_ROLES, alwaysShown],
      [HOSTING, alwaysHidden],
      [DAILY, alwaysHidden],
    ] as const) {
      const result = await mismatches(table, broken);
      expect({ table: table[1], caught: result.mismatched > 0 }).toEqual({
        table: table[1],
        caught: true,
      });
    }
  }, 30_000);
});
