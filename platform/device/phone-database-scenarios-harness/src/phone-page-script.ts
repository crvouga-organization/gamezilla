import type { NativeSqlitePlugin } from '@platform/device-capacitor-client/wall-capacitor-sqlite';
import { createNativeSqliteClient } from '@platform/device-capacitor-client/wall-capacitor-sqlite';
import { schedulePipelinedCommit } from '@platform/sql-client-shared/interface';

export function startPage(
  database: string,
  plugin: NativeSqlitePlugin,
  reload: () => void
) {
  const client = Object.assign(createNativeSqliteClient(database, plugin), {
    isOwner: () => true,
    onChanged: () => () => undefined,
  });
  return {
    client,
    commitEarly: schedulePipelinedCommit,
    clearLocalData: async () => {
      await client.resetDatabase().catch(() => undefined);
      reload();
    },
  };
}
