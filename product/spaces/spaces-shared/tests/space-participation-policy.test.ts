import { describe, expect, test } from 'bun:test';

import { isSpaceHostActor } from '@product/space-membership-shared/space-participation-policy';

describe('host identity drift', () => {
  test('host account owns the space after its member id drifted to a device id', () => {
    expect(
      isSpaceHostActor({
        hostId: 'dev-1',
        hostMemberId: 'dev-1',
        hostAccountId: 'acct-1',
        memberId: 'acct-1',
        accountId: 'acct-1',
        deviceId: 'dev-2',
      })
    ).toBe(true);
  });

  test('the creating device stays the host when the member id drifted', () => {
    expect(
      isSpaceHostActor({
        hostId: 'dev-anon',
        hostMemberId: 'dev-anon',
        hostAccountId: null,
        memberId: 'host-acct',
        accountId: 'host-acct',
        deviceId: 'dev-anon',
      })
    ).toBe(true);
  });

  test('the host account stays the host when the member id drifted', () => {
    expect(
      isSpaceHostActor({
        hostId: 'other-device',
        hostMemberId: 'dev-anon',
        hostAccountId: 'host-acct',
        memberId: 'host-acct',
        accountId: 'host-acct',
        deviceId: 'host-device-2',
      })
    ).toBe(true);
  });

  // regression: shared-device-takes-over-space
  test('someone else signing in on the device that started the space does not host it', () => {
    expect(
      isSpaceHostActor({
        hostId: 'family-tablet',
        hostMemberId: 'alice',
        hostAccountId: 'alice',
        memberId: 'bob',
        accountId: 'bob',
        deviceId: 'family-tablet',
      })
    ).toBe(false);
  });
});
