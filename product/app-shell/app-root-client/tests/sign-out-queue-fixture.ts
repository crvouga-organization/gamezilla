import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { signOutQueue } from '@product/app-root-client/app-auth-provider';

export const signedIn = {
  userId: () => 'alice',
  deviceId: () => 'device-1',
  sessionToken: () => 'session',
};

export const READ_EDITS = sql<{ id: string }>`
  SELECT id FROM sync_engine_mutations WHERE deleted_at IS NULL
`;

export async function queueEdit(db: SqlClient) {
  await db.run(sql`INSERT INTO sync_engine_mutations (id, name, args, client_id, seq, created_at)
    VALUES ('mine', 'edit', '{}', 'device-1', 1, '2026-11-01T08:59:59Z'),
           ('theirs', 'edit', '{}', 'device-2', 1, '2026-11-01T08:59:59Z')`);
}

export function reopeningDatabase(sessionToken = signedIn.sessionToken) {
  const next = Promise.withResolvers<SyncEngine>();
  const open = () => next.promise;
  const identity = { ...signedIn, sessionToken };
  const queue = signOutQueue(identity, () => null, open);
  return { queue, resume: next.resolve };
}
