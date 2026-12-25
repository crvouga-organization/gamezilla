import { requestReadSharing } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type { AccountPrivacyGuard } from '@product/app-module-shared/account-privacy';

const ACCOUNT_PRIVACY_READ_CACHE_KEY = 'account-privacy';

export const accountPrivacyGuard: AccountPrivacyGuard =
  (contributions) => async (ctx) => {
    const deleted = await requestReadSharing.shareRows(
      ctx.tx,
      ACCOUNT_PRIVACY_READ_CACHE_KEY,
      `deletion_at:${ctx.env.actorId}`,
      () =>
        ctx.tx.query(
          sql<
            Record<string, unknown>
          >`SELECT deletion_at FROM profile_account_privacy WHERE owner_id = ${ctx.env.actorId}`
        )
    );
    if (deleted[0]?.['deletion_at'] != null)
      throw new MutationError(
        'account_deleted',
        'This account was deleted. Sign in again to start a new account.'
      );
    if (ctx.name !== 'confirmAccountDeletion') return;
    for (const contribution of contributions) await contribution.withdraw(ctx);
  };
