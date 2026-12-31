import { Outbox } from '@platform/outbox-shared/outbox';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  eraseAccount,
  prepareExport,
} from '@product/account-privacy-shared/messages';
import {
  ERASE_AHEAD_OF_DEADLINE_MS,
  ERASE_WITHIN_MS,
  EXPORT_READY_WITHIN_MS,
  schedulePrivacyRequestDue,
} from '@product/account-privacy-shared/privacy-deadlines';

export const ASKED = Date.parse('2026-10-01T00:00:00.000Z');
export const MINUTE = 60_000;
export const ACCOUNT = 'alice';

const roomsNotUsed = async (): Promise<never> => {
  throw new Error('these tests never reach a room');
};
export const NO_ROOMS: RoomServicePort = {
  read: roomsNotUsed,
  hasAuthority: roomsNotUsed,
  setAvailability: roomsNotUsed,
  send: roomsNotUsed,
  disconnect: roomsNotUsed,
  sendAndDisconnect: roomsNotUsed,
  eraseIdentity: roomsNotUsed,
};

export async function ask(
  db: SqlClient,
  request: 'deletion' | 'export',
  createId: () => string
): Promise<void> {
  const asked = new Date(ASKED).toISOString();
  const ctx = { tx: db, env: { now: () => new Date(ASKED), createId } };
  const outbox = new Outbox(ctx);
  if (request === 'export') {
    await db.run(sql`
      INSERT INTO profile_account_privacy (id, owner_id, export_status, requested_at)
      VALUES (${ACCOUNT}, ${ACCOUNT}, ${'Preparing'}, ${asked})
    `);
    await outbox.send({
      id: createId(),
      message: prepareExport({ accountId: ACCOUNT }),
      availableAt: new Date(ASKED + 1_000),
    });
    await schedulePrivacyRequestDue(ctx, {
      accountId: ACCOUNT,
      request: 'export',
      deadlineAtMs: ASKED + EXPORT_READY_WITHIN_MS,
    });
    return;
  }
  const eraseBy = ASKED + ERASE_WITHIN_MS;
  await db.run(sql`
    INSERT INTO profile_account_privacy (id, owner_id, deletion_at, erase_by, export_status, cancellation_status)
    VALUES (${ACCOUNT}, ${ACCOUNT}, ${asked}, ${new Date(eraseBy).toISOString()}, ${'Expired'}, ${'pending'})
  `);
  await outbox.send({
    id: createId(),
    message: eraseAccount({ accountId: ACCOUNT }),
    availableAt: new Date(eraseBy - ERASE_AHEAD_OF_DEADLINE_MS),
  });
  await schedulePrivacyRequestDue(ctx, {
    accountId: ACCOUNT,
    request: 'deletion',
    deadlineAtMs: eraseBy,
  });
}
