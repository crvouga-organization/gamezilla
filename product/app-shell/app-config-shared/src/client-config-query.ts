import { requestReadSharing } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { ClientConfigKey } from './client-config-keys';
import { clientPermissionPolicy } from './client-permission-policy';
import { clientConfigChannels } from './sync-topics';

export const clientConfig = defineQuery({
  name: 'clientConfig',
  entryChannel: () => clientConfigChannels(),
  async run(ctx) {
    const rows = await requestReadSharing.shareRows(
      ctx.db,
      'access',
      'client_config:all',
      () =>
        ctx.db.query(
          sql`SELECT id, value, deleted_at FROM client_config ORDER BY id`
        )
    );
    return {
      client_config: rows.map((row) =>
        row['id'] === ClientConfigKey.permissionPolicy
          ? {
              ...row,
              value: clientPermissionPolicy(row['value'], ctx.env.accountId),
            }
          : row
      ),
    };
  },
});

export const CLIENT_CONFIG_QUERIES = [clientConfig] as const;
