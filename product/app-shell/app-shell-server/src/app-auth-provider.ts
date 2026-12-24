import { prefetchLinkedPopulationOwnership } from '@product/synthetic-population-server/session-fencing';
import { syntheticPopulationSignInMail } from '@product/synthetic-population-server/sign-in-inbox';
import { inhouseAuthProviderWith } from '@platform/sign-in-inhouse-server/inhouse-auth-provider';
import { idpSchema } from '@platform/sign-in-inhouse-shared/tables';
import type { AuthProviderModule } from '@platform/sign-in-shared/auth-provider-module';
import {
  stashLinkedAccountPrivacyRead,
  wantsLinkedAccountPrivacyPrefetch,
} from '@platform/sign-in-shared/linked-account-privacy-prefetch';
import {
  deferredPopulationOwnershipLock,
  skipsLinkedPopulationOwnershipPrefetch,
  stashLinkedPopulationOwnershipLock,
  wantsLinkedPopulationOwnershipPrefetch,
} from '@platform/sign-in-shared/population-ownership-prefetch';
import sql from '@platform/sql-shared/sql';

export const APP_AUTH_SCHEMA = idpSchema;

export const APP_AUTH_PROVIDER: AuthProviderModule = inhouseAuthProviderWith({
  linkAppAccount: true,
  onLinkedSessionPrefetch(tx, { tokenHash, provider }) {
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
    if (skipsLinkedPopulationOwnershipPrefetch(tx)) {
      return;
    }
    if (wantsLinkedPopulationOwnershipPrefetch(tx)) {
      const ownership = deferredPopulationOwnershipLock.stage(tx, () =>
        tx.query(sql<Record<string, unknown>>`
        UPDATE population_users
        SET updated_at = updated_at
        WHERE account_id = (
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
          AND deleted_at IS NULL
        RETURNING id, device_id, worker_id, lease_until
      `)
      );
      void ownership.catch(() => undefined);
      stashLinkedPopulationOwnershipLock(tx, ownership);
    } else {
      prefetchLinkedPopulationOwnership(tx, { tokenHash, provider });
    }
  },
  emailLinks: (env) =>
    syntheticPopulationSignInMail({
      getDb: env.getSql,
      ports: { clock: env.clock, createId: env.createId },
    }),
});
