import type { TableDef } from '@platform/db-schema-shared/define-table';
import type { DecisionLayer } from '@platform/dmn-shared/registry';
import sql from '@platform/sql-shared/sql';
import { refuseOverLimit } from '@product/feedback-server/bug-report-intake';
import { bugReportDailyLimitOnServer } from '@product/permissions-server/bug-reporter-trust';
import { consumeQuotaMutation } from '@product/permissions-shared/consume-quota-mutation';
import {
  CASE_NOW_MS,
  countInput,
  identityFor,
  personOf,
} from '@product/permissions-shared/people';
import type { LEDGER_QUOTA_ACTIONS } from '@product/permissions-shared/permission-catalog';
import { permissionPolicyForAdmins } from '@product/permissions-shared/permission-policy';
import {
  replayOperation,
  serverEnforcementLayer,
} from '@product/permissions-shared/server';
import {
  openConformanceDb,
  seedAccess,
} from '@product/permissions-shared/world';

import {
  dailyBugReportLimitApplicationLayer,
  dailyIdentityQuotaApplicationLayer,
} from './application';

type QuotaCase = {
  readonly quota: (typeof LEDGER_QUOTA_ACTIONS)[number];
  readonly countInput: string;
  readonly deniedReason: string;
};

export function dailyQuotaLayers(
  tables: readonly TableDef[],
  options: QuotaCase
) {
  return {
    'application decision': dailyIdentityQuotaApplicationLayer(options),
    'server enforcement': dailyQuotaServerLayer(tables, options),
  };
}

export function dailyBugReportLayers(tables: readonly TableDef[]) {
  return {
    'application decision': dailyBugReportLimitApplicationLayer(),
    'server enforcement': dailyBugReportServerLayer(tables),
  };
}

function dailyQuotaServerLayer(
  tables: readonly TableDef[],
  options: QuotaCase
): DecisionLayer {
  const id = 'requested-charge';
  const consume = replayOperation(consumeQuotaMutation, () => ({
    id,
    quota: options.quota,
    idempotencyKey: id,
  }));
  return serverEnforcementLayer({
    tables,
    reasons: { quota_exhausted: options.deniedReason },
    async seed({ db, env, input, nowMs }) {
      const used = countInput(input, options.countInput);
      if (used === 0) return;
      const at = new Date(nowMs).toISOString();
      await db.run(sql`
        INSERT INTO permissions_quota_ledger (
          id, owner_id, quota, idempotency_key, amount, consumed_at,
          policy_version, created_at, updated_at, deleted_at
        ) VALUES (
          ${'prior'}, ${env.actorId}, ${options.quota}, ${'prior'},
          ${used}, ${at}, ${'seeded'}, ${at}, ${at}, ${null}
        )
      `);
    },
    operationFor: () => async (c) => {
      await consume(c);
      const rows = await c.db.query(sql<{ id: string }>`
        SELECT id FROM permissions_quota_ledger
        WHERE id = ${id} AND owner_id = ${c.env.actorId}
          AND quota = ${options.quota} AND amount = 1 AND deleted_at IS NULL
      `);
      if (rows.length !== 1) throw new Error('Quota charge was not recorded');
    },
  });
}

function dailyBugReportServerLayer(tables: readonly TableDef[]): DecisionLayer {
  return {
    observes: ['answer', 'reason'],
    async decide(input) {
      const identity = identityFor(personOf(input));
      const authorized = input['authorized for administration'] === 'yes';
      const db = await openConformanceDb(tables);
      try {
        await seedAccess(db, {
          input,
          nowMs: CASE_NOW_MS,
          policy: permissionPolicyForAdmins(
            authorized && identity.accountId !== null
              ? [identity.accountId]
              : []
          ),
        });
        const limit = await bugReportDailyLimitOnServer(db, {
          actor: {
            deviceId: identity.actorId,
            accountId: identity.accountId,
            isAnon: identity.isAnon,
          },
          nowMs: CASE_NOW_MS,
        });
        const used = countInput(input, 'bug reports submitted today');
        const refusal = refuseOverLimit(limit, {
          fromDevice: used,
          total: used,
        });
        if (refusal === null) return { answer: 'yes', reason: 'none' };
        if (refusal.status !== 429)
          throw new Error('Unexpected bug report refusal');
        return { answer: 'no', reason: refusal.error.toLowerCase() };
      } finally {
        await db.disconnect();
      }
    },
  };
}
