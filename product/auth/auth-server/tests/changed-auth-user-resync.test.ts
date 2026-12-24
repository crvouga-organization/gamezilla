import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { ChangedAuthUserResync } from '@product/auth-server/changed-auth-user-resync';
import { ownAccountDevices } from '@product/auth-shared/own-account-devices-query';
import { retypeSql, type Sql } from '@platform/sql-shared/sql';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import {
  authServerListing,
  EXTERNAL_USER,
  GOOGLE,
  openChangedAuthUser,
  PHONE,
  TABLET,
} from './changed-auth-user-fixture';

function rowQuery(query: Sql<unknown>): Sql<QueryRow> {
  return retypeSql<QueryRow>(query);
}

describe('a device signed out of an account is signed into it nowhere', () => {
  let h: Awaited<ReturnType<typeof openChangedAuthUser>>;

  beforeEach(async () => {
    h = await openChangedAuthUser();
  });

  afterEach(async () => {
    await h.db.disconnect();
  });

  // regression: forced-sign-out-stale-device-row
  test('an account left with no sign-in method has no device signed into it', async () => {
    const account = await h.bobOnTwoDevices();
    expect(await h.signedInDevices(account)).toEqual([PHONE, TABLET]);

    await new ChangedAuthUserResync(h.db, authServerListing([]), h.time).resync(
      EXTERNAL_USER
    );

    expect(await h.signedInDevices(account)).toEqual([]);
  });

  test('an account that keeps a sign-in method keeps its devices', async () => {
    const account = await h.bobOnTwoDevices();

    await new ChangedAuthUserResync(
      h.db,
      authServerListing([GOOGLE]),
      h.time
    ).resync(EXTERNAL_USER);

    expect(await h.signedInDevices(account)).toEqual([PHONE, TABLET]);
  });

  // regression: forced-sign-out-stale-device-row
  test('a device that left an account receives its own tombstone there', async () => {
    const account = await h.bobOnTwoDevices();
    const { userId: guest } = await h.anonUsers.ensureForDevice({
      deviceId: PHONE,
    });

    const tables = await ownAccountDevices.run(
      {
        db: { query: (q) => h.db.query(rowQuery(q)) },
        env: {
          actorId: guest,
          deviceId: PHONE,
          accountId: null,
          isAnon: true,
          now: () => new Date(h.time.now()),
        },
      },
      {}
    );

    expect(tables['auth_account_devices']).toEqual([
      expect.objectContaining({
        user_id: account,
        device_id: PHONE,
        deleted_at: expect.any(String),
      }),
    ]);
  });
});
