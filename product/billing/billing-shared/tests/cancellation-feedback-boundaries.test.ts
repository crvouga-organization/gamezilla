import { expect, test } from 'bun:test';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import {
  createPredictedWriteSlot,
  predictedWriteRows,
} from '@platform/sync-engine-shared/predicted-write';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { wrapMutationDbWithFallback } from '@platform/sync-engine-shared/write-capture';
import { BILLING_PRIVACY } from '@product/billing-shared/account-privacy';
import { myCancellationFeedback } from '@product/billing-shared/my-cancellation-feedback-query';
import {
  cancellationFeedbackArgsSchema,
  shareCancellationFeedbackMutation,
} from '@product/billing-shared/share-cancellation-feedback-mutation';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { CASE_NOW_MS, DMN_INPUT } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
  seedAccess,
} from '@product/permissions-shared/world';

async function fixture() {
  const db = await openConformanceDb(BILLING_TABLES);
  const env = mutationEnvFor('account without a subscription', CASE_NOW_MS);
  await seedAccess(db, {
    input: {
      [DMN_INPUT.who]: 'account without a subscription',
      [DMN_INPUT.payments]: 'yes',
    },
    nowMs: CASE_NOW_MS,
  });
  for (const [id, owner] of [
    ['mine', env.actorId],
    ['theirs', 'bob'],
  ]) {
    await db.run(sql`INSERT INTO billing_subscriptions
      (id, account_id, provider, provider_subscription_id, status, cancel_at_period_end, created_at, updated_at)
      VALUES (${id}, ${owner}, ${'provider'}, ${id}, ${'active'}, ${true}, ${env.now().toISOString()}, ${env.now().toISOString()})`);
  }
  const ctx = { tx: wrapMutationDb(db, env).tx, env };
  return { db, env, ctx };
}

type RoomsPort = Parameters<typeof BILLING_PRIVACY.snapshot>[1];

const forbidRooms = (): never => {
  throw new Error('Billing privacy must not call the rooms service');
};

const rooms: RoomsPort = {
  read: forbidRooms,
  hasAuthority: forbidRooms,
  setAvailability: forbidRooms,
  send: forbidRooms,
  disconnect: forbidRooms,
  sendAndDisconnect: forbidRooms,
  eraseIdentity: forbidRooms,
};

test('feedback ownership is enforced on writes and raw query scope', async () => {
  const { db, env, ctx } = await fixture();
  try {
    const answer = {
      subscriptionId: 'mine',
      reason: 'price' as const,
      comment: '',
    };
    await shareCancellationFeedbackMutation.run(ctx, answer);
    await shareCancellationFeedbackMutation.run(ctx, {
      ...answer,
      comment: 'Replacement',
    });
    await expect(
      shareCancellationFeedbackMutation.run(ctx, {
        ...answer,
        subscriptionId: 'theirs',
      })
    ).rejects.toMatchObject({ code: 'CANCELLATION_REQUIRED' });
    const queryDb: QueryCtx['db'] = {
      query: (query) => db.query(sql<QueryRow>`${query}`),
    };
    const own = await myCancellationFeedback.run({ db: queryDb, env }, {});
    expect(own['billing_cancellation_feedback']).toHaveLength(1);
    expect(own['billing_cancellation_feedback']?.[0]?.['comment']).toBe(
      'Replacement'
    );
    const other = await myCancellationFeedback.run(
      { db: queryDb, env: { ...env, actorId: 'bob', accountId: 'bob' } },
      {}
    );
    expect(other['billing_cancellation_feedback']).toEqual([]);
    await expect(
      shareCancellationFeedbackMutation.run(
        { ...ctx, env: mutationEnvFor('guest', CASE_NOW_MS) },
        answer
      )
    ).rejects.toMatchObject({ code: 'requires_account' });
  } finally {
    await db.disconnect();
  }
});

test('feedback export and erasure treat comments as personal data', async () => {
  const { db, env, ctx } = await fixture();
  try {
    await shareCancellationFeedbackMutation.run(ctx, {
      subscriptionId: 'mine',
      reason: '',
      comment: 'Personal explanation',
    });
    expect(await BILLING_PRIVACY.snapshot(ctx, rooms)).toMatchObject({
      cancellationFeedback: [{ reason: '', comment: 'Personal explanation' }],
    });
    await db.run(
      sql`UPDATE billing_cancellation_feedback SET deleted_at = ${env.now().toISOString()} WHERE account_id = ${env.actorId}`
    );
    await BILLING_PRIVACY.erase(ctx, rooms);
    const rows = await db.query(
      sql<
        Record<string, unknown>
      >`SELECT account_id, subscription_id, reason, comment FROM billing_cancellation_feedback`
    );
    expect(rows).toEqual([
      { account_id: null, subscription_id: null, reason: null, comment: null },
    ]);
    expect(await BILLING_PRIVACY.snapshot(ctx, rooms)).toMatchObject({
      cancellationFeedback: [],
    });
  } finally {
    await db.disconnect();
  }
});

test('feedback input accepts empty optional fields and bounds untrusted comments and reasons', () => {
  const empty = { subscriptionId: 'mine', reason: '', comment: '' };
  expect(cancellationFeedbackArgsSchema.safeParse(empty).success).toBe(true);
  expect(
    cancellationFeedbackArgsSchema.safeParse({
      ...empty,
      comment: 'x'.repeat(2000),
    }).success
  ).toBe(true);
  expect(
    cancellationFeedbackArgsSchema.safeParse({
      ...empty,
      comment: 'x'.repeat(2001),
    }).success
  ).toBe(false);
  expect(
    cancellationFeedbackArgsSchema.safeParse({
      ...empty,
      reason: 'unrecognized',
    }).success
  ).toBe(false);
});

test('changing feedback dates it to the change, so reports by time see it', async () => {
  const { db, env, ctx } = await fixture();
  try {
    const answer = {
      subscriptionId: 'mine',
      reason: 'price' as const,
      comment: '',
    };
    await shareCancellationFeedbackMutation.run(ctx, answer);
    const later = mutationEnvFor(
      'account without a subscription',
      CASE_NOW_MS + 86_400_000
    );
    await shareCancellationFeedbackMutation.run(
      { tx: wrapMutationDb(db, later).tx, env: later },
      { ...answer, reason: 'low usage' }
    );
    const [row] = await db.query(
      sql<{
        updated_at: string;
        reason: string;
      }>`SELECT updated_at, reason FROM billing_cancellation_feedback WHERE account_id = ${env.actorId}`
    );
    expect(row?.reason).toBe('low usage');
    expect(Date.parse(String(row?.updated_at))).toBe(CASE_NOW_MS + 86_400_000);
  } finally {
    await db.disconnect();
  }
});

test('shareCancellationFeedback coalesces into at most 2 waves without LocalWriteReplay', async () => {
  const { db, env } = await fixture();
  const clientEnv = { ...env, coalescedLocalWrite: true };
  try {
    let inFlight = 0;
    let waves = 0;
    const pendingWrites: Array<() => Promise<void>> = [];
    const track = async <T>(exec: () => Promise<T>): Promise<T> => {
      if (inFlight === 0) waves += 1;
      inFlight += 1;
      await new Promise((resolve) => setImmediate(resolve));
      try {
        return await exec();
      } finally {
        inFlight -= 1;
      }
    };
    const coalesced: SqlTx = {
      query: (query) => {
        if (
          /^(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(query.sql.trimStart())
        ) {
          const slot = createPredictedWriteSlot();
          pendingWrites.push(async () => {
            slot.posted = true;
            const rows = await db.query(query);
            slot.real = rows;
            for (const follow of slot.follows) follow(rows);
            slot.resolveReady(rows);
          });
          return Promise.resolve(predictedWriteRows(slot));
        }
        return track(() => db.query(query));
      },
      run: (query) => track(() => db.run(query)),
    };
    const scoped = attachRequestReadScope(coalesced);
    const wrapped = wrapMutationDbWithFallback(scoped, clientEnv, () => {
      throw new Error('AST fallback must not run during cancellation feedback');
    });
    await shareCancellationFeedbackMutation.run(
      { tx: wrapped.tx, env: clientEnv },
      { subscriptionId: 'mine', reason: 'price', comment: 'too pricey' }
    );
    if (pendingWrites.length > 0) {
      await track(async () => {
        for (const write of pendingWrites) await write();
      });
    }
    expect(waves).toBeLessThanOrEqual(2);
  } finally {
    await db.disconnect();
  }
});
