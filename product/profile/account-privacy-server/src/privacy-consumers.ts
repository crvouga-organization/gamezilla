import type { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { Outbox } from '@platform/outbox-shared/outbox';
import type { OutboxConsumerCtx } from '@platform/outbox-shared/types';
import { roomsWithKept } from '@platform/room-server/kept-rooms';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { runWithSqlSavepoint } from '@platform/sql-client-shared/statements';
import { isTransientConflict } from '@platform/sql-client-shared/transient-conflict';
import sql from '@platform/sql-shared/sql';
import {
  eraseAccount,
  expireExport,
  prepareExport,
  withdrawAccount,
} from '@product/account-privacy-shared/messages';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';
import { accountWithdrawalChanged } from '@product/app-module-shared/account-privacy';
import { accountContext, type KeptRoomStoreFactory } from './account-context';
import {
  deleteExportObject,
  EXPORT_EXPIRY_CONSUMER,
  expireReadyExport,
} from './export-cleanup';
import {
  exportDeadlineOf,
  type PrivacyRequestJudged,
  privacyRequestDueConsumer,
  privacyRequestOf,
  recordPrivacyRequest,
} from './privacy-request-outcomes';
import { inStableOrder } from './snapshot-order';

async function peopleOnDevicesOf(
  ctx: OutboxConsumerCtx,
  accountId: string
): Promise<readonly string[]> {
  const rows = await ctx.tx.query(sql<{ readonly user_id: string }>`
    SELECT DISTINCT device.user_id
    FROM auth_account_devices AS used
    INNER JOIN auth_devices AS device ON device.id = used.device_id
    WHERE used.user_id = ${accountId} AND device.user_id IS NOT NULL
  `);
  return rows.map((row) => row.user_id);
}

async function updateWithdrawalStatus(
  ctx: OutboxConsumerCtx,
  accountId: string,
  contributions: readonly AccountPrivacyContribution[]
) {
  const context = accountContext(accountId, ctx.tx, ctx);
  const states: Array<'pending' | 'complete'> = [];
  for (const contribution of contributions) {
    states.push(
      contribution.withdrawalStatus === 'immediate'
        ? 'complete'
        : await contribution.withdrawalStatus(context)
    );
  }
  const status = states.includes('pending') ? 'pending' : 'complete';
  await ctx.tx.run(
    sql`UPDATE profile_account_privacy SET cancellation_status = ${status} WHERE owner_id = ${accountId}`
  );
  await ctx.tx.run(
    sql`UPDATE profile_deletion_receipts SET cancellation_status = ${status} WHERE owner_id = ${accountId}`
  );
  const people = await peopleOnDevicesOf(ctx, accountId);
  return { notifyUserIds: [...new Set([accountId, ...people])] };
}

async function buildAndUploadExport(args: {
  readonly ctx: OutboxConsumerCtx;
  readonly accountId: string;
  readonly ports: ExportPorts;
  readonly exportKey: string;
  readonly requestedAt: string;
}): Promise<boolean> {
  const { ctx, accountId, ports, exportKey } = args;
  const categories = new Map<string, unknown>();
  const rooms = roomsWithKept(
    ports.rooms,
    ctx.objectStore,
    ports.createKeptRoomStore?.(ctx.tx, ctx.clock, ctx.createId)
  );
  for (const contribution of ports.contributions) {
    if (categories.has(contribution.name))
      throw new Error('Duplicate personal data category');
    categories.set(
      contribution.name,
      inStableOrder(
        await contribution.snapshot(
          accountContext(accountId, ctx.tx, ctx),
          rooms
        )
      )
    );
  }
  const detail = JSON.stringify(
    { accountId, categories: Object.fromEntries(categories) },
    null,
    2
  );
  if (ctx.objectStore === undefined)
    throw new Error('Export storage port missing');
  const preparedAt = new Date(ctx.clock.now()).toISOString();
  const sections = [...categories]
    .map(([name, value]) => `${name}\n${JSON.stringify(value, null, 2)}`)
    .join('\n\n');
  const summary = `Personal data for your account\nPrepared ${preparedAt}\n\n${sections}`;
  const claimed = await ctx.tx.run(
    sql`UPDATE profile_account_privacy SET export_status = ${'Ready'}, ready_at = ${preparedAt}, export_detail = ${detail}, export_summary = ${summary} WHERE owner_id = ${accountId} AND deletion_at IS NULL AND export_status = ${'Preparing'} AND requested_at = ${args.requestedAt}`
  );
  if (claimed.changes === 0) return false;
  await new Outbox(accountContext(accountId, ctx.tx, ctx)).send({
    id: ctx.createId(),
    message: expireExport({ accountId }),
    availableAt: new Date(ctx.clock.now() + 7 * 86_400_000),
  });
  await ctx.objectStore.put(
    exportKey,
    new TextEncoder().encode(detail),
    'application/json'
  );
  return true;
}

async function generateExport(
  ctx: OutboxConsumerCtx,
  accountId: string,
  ports: ExportPorts
): Promise<void> {
  const state = await ctx.tx.query(
    sql<{
      deletion_at: string | null;
      export_status: string;
      requested_at: string | null;
    }>`SELECT deletion_at, export_status, requested_at FROM profile_account_privacy WHERE owner_id = ${accountId}`
  );
  if (state[0]?.deletion_at != null || state[0]?.export_status !== 'Preparing')
    return;
  const requestedAt = state[0].requested_at;
  if (requestedAt === null)
    throw new Error('Missing personal export request time');
  const deadline = exportDeadlineOf(await privacyRequestOf(ctx, accountId));
  const exportKey = `privacy/exports/${accountId}.json`;
  let uploaded = false;
  const succeeded = await runWithSqlSavepoint({
    tx: ctx.tx,
    name: 'export_work',
    shouldRethrow: isTransientConflict,
    run: async () => {
      uploaded = await buildAndUploadExport({
        ctx,
        accountId,
        ports,
        exportKey,
        requestedAt,
      });
    },
    onRollback: async () => {
      const failed = await ctx.tx.run(
        sql`UPDATE profile_account_privacy SET export_status = ${'ExportFailed'}, ready_at = ${null}, export_detail = ${null}, export_summary = ${null} WHERE owner_id = ${accountId} AND deletion_at IS NULL AND export_status = ${'Preparing'} AND requested_at = ${requestedAt}`
      );
      if (failed.changes === 0) return;
      await new Outbox(accountContext(accountId, ctx.tx, ctx)).send({
        id: ctx.createId(),
        message: expireExport({ accountId }),
      });
      ports.judged(false);
    },
  });
  if (succeeded && uploaded && deadline !== null && ctx.clock.now() <= deadline)
    ports.judged(true);
}

type ExportPorts = {
  readonly contributions: readonly AccountPrivacyContribution[];
  readonly rooms: RoomServicePort;
  readonly judged: PrivacyRequestJudged;
  readonly createKeptRoomStore?: KeptRoomStoreFactory | undefined;
};

async function eraseAccountData(
  ctx: OutboxConsumerCtx,
  accountId: string,
  ports: ExportPorts
): Promise<void> {
  const before = await privacyRequestOf(ctx, accountId);
  const rooms = roomsWithKept(
    ports.rooms,
    ctx.objectStore,
    ports.createKeptRoomStore?.(ctx.tx, ctx.clock, ctx.createId)
  );
  for (const contribution of ports.contributions)
    await contribution.erase(accountContext(accountId, ctx.tx, ctx), rooms);
  const nowMs = ctx.clock.now();
  await ctx.tx.run(
    sql`UPDATE profile_account_privacy SET erased_at = ${new Date(nowMs).toISOString()}, export_detail = ${null}, export_summary = ${null} WHERE owner_id = ${accountId}`
  );
  if (
    before !== null &&
    before.erased_at === null &&
    before.erase_by !== null &&
    nowMs <= new Date(before.erase_by).getTime()
  )
    ports.judged(true);
}

async function withdrawWithExportDelete(
  ctx: OutboxConsumerCtx,
  accountId: string,
  contributions: readonly AccountPrivacyContribution[]
) {
  await deleteExportObject(ctx, accountId);
  return updateWithdrawalStatus(ctx, accountId, contributions);
}

export function registerPrivacyConsumers(
  registry: OutboxConsumerRegistry,
  contributions: readonly AccountPrivacyContribution[],
  rooms: RoomServicePort,
  options: {
    readonly exportPreparation?: 'automatic' | 'on-demand';
    readonly judged?: PrivacyRequestJudged;
    readonly createKeptRoomStore?: KeptRoomStoreFactory;
  } = {}
): void {
  const judged = options.judged ?? recordPrivacyRequest;
  const exportPreparation = options.exportPreparation ?? 'automatic';
  const createKeptRoomStore = options.createKeptRoomStore;
  registry.register({
    id: 'profile-withdrawal-status',
    on: accountWithdrawalChanged,
    handler: (ctx, payload) =>
      updateWithdrawalStatus(ctx, payload.accountId, contributions),
  });
  registry.register({
    id: EXPORT_EXPIRY_CONSUMER,
    delivery: 'background',
    on: expireExport,
    handler: (ctx, payload) => expireReadyExport(ctx, payload.accountId),
  });
  if (exportPreparation === 'automatic')
    registry.register(
      exportPreparationConsumer(
        contributions,
        rooms,
        judged,
        createKeptRoomStore
      )
    );
  registry.register({
    id: 'profile-erase-account',
    delivery: 'background',
    on: eraseAccount,
    handler: (ctx, payload) =>
      eraseAccountData(ctx, payload.accountId, {
        contributions,
        rooms,
        judged,
        createKeptRoomStore,
      }),
  });
  registry.register(privacyRequestDueConsumer(judged));
  registry.register({
    id: 'profile-withdraw-account',
    on: withdrawAccount,
    handler: (ctx, payload) =>
      withdrawWithExportDelete(ctx, payload.accountId, contributions),
  });
}

export function exportPreparationConsumer(
  contributions: readonly AccountPrivacyContribution[],
  rooms: RoomServicePort,
  judged: PrivacyRequestJudged = recordPrivacyRequest,
  createKeptRoomStore?: KeptRoomStoreFactory
) {
  return {
    id: 'profile-prepare-export',
    delivery: 'background' as const,
    on: prepareExport,
    handler: async (
      ctx: OutboxConsumerCtx,
      payload: { readonly accountId: string }
    ) => {
      await generateExport(ctx, payload.accountId, {
        contributions,
        rooms,
        judged,
        createKeptRoomStore,
      });
      return { notifyUserIds: [payload.accountId] };
    },
  };
}
