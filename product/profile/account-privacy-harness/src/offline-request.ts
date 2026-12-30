import { createMutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import { readPending } from '@platform/sync-engine-snapshots-client/stored-mutation-rows';
import { confirmAccountDeletionMutation } from '@product/account-privacy-shared/confirm-account-deletion-mutation';
import { requestPersonalDataExportMutation } from '@product/account-privacy-shared/request-personal-data-export-mutation';
import {
  OperationRefused,
  type ServerCase,
} from '@product/permissions-shared/server';
export async function offlineRequest(c: ServerCase) {
  await ensureFrameworkSchema(c.db);
  const { serverNow: _serverNow, ...env } = c.env;
  const { deviceId, createId } = env;
  const client = createMutationClient({
    db: c.db,
    ids: { clientId: deviceId },
    env,
    createId,
    connectivity: { isOnline: () => false },
  });
  const answer =
    c.input['what they want to do'] === 'delete their account'
      ? await client.mutate(confirmAccountDeletionMutation, { confirmed: true })
      : await client.mutate(requestPersonalDataExportMutation, {});
  if (answer.ok || answer.failures[0]?.code !== 'OFFLINE')
    throw new Error('The offline request was not refused at submission');
  if ((await readPending(c.db, deviceId, 1)).length !== 0)
    throw new Error(
      'An offline privacy request could reach the server after reconnection'
    );
  throw new OperationRefused(
    'The disconnected device delivered no privacy request'
  );
}
