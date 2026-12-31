import { Outbox } from '@platform/outbox-shared/outbox';
import type {
  OutboxConsumerCtx,
  OutboxSendCtx,
} from '@platform/outbox-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { expireExport } from '@product/account-privacy-shared/messages';

export const EXPORT_EXPIRY_CONSUMER = 'profile-expire-export';

const CLEANUP_BATCH_SIZE = 100;

export async function queueLegacyExportCleanup(
  db: Pick<SqlClient, 'query' | 'transaction'>,
  env: OutboxSendCtx['env']
): Promise<boolean> {
  const [count] = await db.query(sql<{ total: number | string }>`
    SELECT COUNT(*) AS total FROM profile_account_privacy
    WHERE export_status = ${'ExportFailed'} AND ready_at IS NULL
  `);
  const total = Number(count?.total);
  if (!Number.isSafeInteger(total) || total < 0)
    throw new Error('Invalid failed export count');
  if (total === 0) return true;
  const pageLimit = Math.floor(total / CLEANUP_BATCH_SIZE) + 1;
  let cursor: string | null = null;
  for (let index = 0; index < pageLimit; index++) {
    const page: CleanupPage = await db.transaction((tx) =>
      queueCleanupPage({ tx, env }, cursor)
    );
    if (page === 'blocked') return false;
    if (page === 'done') return true;
    cursor = page.after;
  }
  return false;
}

type CleanupPage = 'blocked' | 'done' | { readonly after: string };

async function queueCleanupPage(
  ctx: OutboxSendCtx,
  after: string | null
): Promise<CleanupPage> {
  const accounts = await ctx.tx.query(sql<{ owner_id: string }>`
    SELECT owner_id FROM profile_account_privacy
    WHERE export_status = ${'ExportFailed'} AND ready_at IS NULL
    ${after === null ? sql`` : sql`AND owner_id > ${after}`}
    ORDER BY owner_id LIMIT ${CLEANUP_BATCH_SIZE}
  `);
  const last = accounts.at(-1);
  if (last === undefined) return 'done';
  const [subscription] = await ctx.tx.query(sql<{ id: string }>`
    SELECT id FROM outbox_subscriptions WHERE id = ${EXPORT_EXPIRY_CONSUMER} AND type = ${expireExport.type}
  `);
  if (!subscription) return 'blocked';
  const outbox = new Outbox(ctx);
  for (const { owner_id: accountId } of accounts) {
    await outbox.send({
      id: ctx.env.createId(),
      message: expireExport({ accountId }),
    });
  }
  return accounts.length < CLEANUP_BATCH_SIZE
    ? 'done'
    : { after: last.owner_id };
}

export async function deleteExportObject(
  ctx: OutboxConsumerCtx,
  accountId: string
) {
  if (ctx.objectStore === undefined)
    throw new Error('Privacy storage port missing');
  await ctx.objectStore.delete(`privacy/exports/${accountId}.json`);
}

export async function expireReadyExport(
  ctx: OutboxConsumerCtx,
  accountId: string
) {
  const cutoff = new Date(ctx.clock.now() - 7 * 86_400_000).toISOString();
  const rows = await ctx.tx.query(
    sql<{
      export_status: string;
      ready_at: string | null;
    }>`SELECT export_status, ready_at FROM profile_account_privacy WHERE owner_id = ${accountId}`
  );
  const current = rows[0];
  if (
    current?.export_status === 'ExportFailed' ||
    (current?.export_status === 'Preparing' && current.ready_at === null)
  ) {
    const claimed = await ctx.tx.run(
      sql`UPDATE profile_account_privacy SET export_detail = ${null}, export_summary = ${null} WHERE owner_id = ${accountId} AND export_status = ${current.export_status} AND ready_at IS NULL`
    );
    if (claimed.changes > 0) await deleteExportObject(ctx, accountId);
    return;
  }
  if (
    current === undefined ||
    current.export_status !== 'Ready' ||
    current.ready_at == null ||
    Date.parse(String(current.ready_at)) > Date.parse(cutoff)
  )
    return;
  const updated = await ctx.tx.run(
    sql`UPDATE profile_account_privacy SET export_status = ${'Expired'}, export_detail = ${null}, export_summary = ${null} WHERE owner_id = ${accountId} AND export_status = ${'Ready'} AND ready_at = ${current.ready_at}`
  );
  if (updated.changes === 0) return;
  await deleteExportObject(ctx, accountId);
  return { notifyUserIds: [accountId] };
}
