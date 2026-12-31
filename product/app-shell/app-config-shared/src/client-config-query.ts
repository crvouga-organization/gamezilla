import { requestReadSharing } from '@platform/sql-client-shared/statement-cache';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { ClientConfigKey } from './client-config-keys';
import { clientPermissionPolicy } from './client-permission-policy';
import { readStoredClientConfig } from './stored-client-config';
import { clientConfigChannels } from './sync-topics';

export const clientConfig = defineQuery({
  hydrates: ['client_config'],
  name: 'clientConfig',
  changesWith: 'followed',
  entryChannel: () => clientConfigChannels(),
  async run(ctx) {
    const rows = await requestReadSharing.shareRows(
      ctx.db,
      'access',
      'client_config:all',
      () => readStoredClientConfig(ctx.db)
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
