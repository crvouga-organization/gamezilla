import { inhouseAuthProviderWith } from '@platform/sign-in-inhouse-server/inhouse-auth-provider';
import { idpSchema } from '@platform/sign-in-inhouse-shared/tables';
import type { AuthProviderModule } from '@platform/sign-in-shared/auth-provider-module';
import {
  stashLinkedAccountPrivacyRead,
  wantsLinkedAccountPrivacyPrefetch,
} from '@platform/sign-in-shared/linked-account-privacy-prefetch';
import sql from '@platform/sql-shared/sql';
import { PRODUCT_NAME } from '@product/product-identity-shared/product-identity';
import { prefetchLinkedSpaceIds } from './pubsub-space-ids';

export const APP_AUTH_SCHEMA = idpSchema;

export const APP_AUTH_PROVIDER: AuthProviderModule = inhouseAuthProviderWith({
  linkAppAccount: true,
  passkeys: { name: PRODUCT_NAME },
  onLinkedSessionPrefetch(tx, { tokenHash, provider }) {
    prefetchLinkedSpaceIds(tx, tokenHash, provider);
    if (wantsLinkedAccountPrivacyPrefetch(tx)) {
      const privacy = tx.query(sql<Record<string, unknown>>`
        SELECT pap.deletion_at
        FROM profile_account_privacy pap
        WHERE pap.owner_id = (
          SELECT ea.user_id
          FROM idp_sessions s
          INNER JOIN idp_users u ON u.id = s.user_id
          LEFT JOIN auth_external_accounts ea
            ON ea.provider = ${provider}
           AND ea.external_id = s.user_id
          LEFT JOIN auth_users au ON au.id = ea.user_id
          WHERE s.token_hash = ${tokenHash}
            AND s.deleted_at IS NULL
            AND u.deleted_at IS NULL
          ORDER BY s.id, ea.id, au.id
          LIMIT 1
        )
      `);
      void privacy.catch(() => undefined);
      stashLinkedAccountPrivacyRead(tx, privacy);
    }
  },
});
