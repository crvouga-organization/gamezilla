import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { chooseDinosaur } from '@product/profile-harness/profile-actions';
import { chooseDinosaur } from '@product/profile-harness/profile-actions';
||||||| parent of 6c425bf2df (Separate subscription providers and enforce account and permission contracts)
import { setAvatarSeed } from '@product/profile-harness/profile-actions';
=======
import { setAvatarSeed } from '@product/profile-harness/avatar-actions';
>>>>>>> 6c425bf2df (Separate subscription providers and enforce account and permission contracts)
import {
  openProfileAddress,
  pressProfileControl,
  profileAddress,
  profileEditShown,
} from '@product/profile-harness/profile-direct-open';
import { Handles } from '@product/test-ids-shared/handles';
import { openHarness } from './open-profile-harness';

const WAYS_OUT = [
  { address: '/profile/avatar', control: Handles.navBack },
  { address: '/profile/avatar', control: Handles.profileAvatarCancel },
  { address: '/profile/handle', control: Handles.navBack },
  { address: '/profile/handle', control: Handles.profileUsernameCancel },
] as const;

for (const { address, control } of WAYS_OUT) {
  // regression: profile-editor-direct-open-dead-end
  test(`${control} leaves ${address} for Edit profile when the address was opened directly`, async () => {
    await using s = await openHarness();
    await s.apply(openProfileAddress, 'alice', address);
    expect(await s.read(profileAddress, 'alice')).toBe(address);
    await s.apply(pressProfileControl, 'alice', control);
    expect(await s.read(profileAddress, 'alice')).toBe('/profile/edit');
    expect(await s.read(profileEditShown, 'alice')).toBe(true);
  }, 240_000);
}

// regression: profile-editor-direct-open-dead-end
test('discarding avatar changes leaves a directly opened avatar editor for Edit profile', async () => {
  await using s = await openHarness();
  await s.apply(openProfileAddress, 'alice', '/profile/avatar');
  await s.apply(chooseDinosaur, 'alice', 'triceratops');
  await s.apply(pressProfileControl, 'alice', Handles.profileAvatarCancel);
  expect(await s.read(profileAddress, 'alice')).toBe('/profile/avatar');
  await s.apply(
    pressProfileControl,
    'alice',
    Handles.profileAvatarDiscardConfirm
  );
  expect(await s.read(profileAddress, 'alice')).toBe('/profile/edit');
  expect(await s.read(profileEditShown, 'alice')).toBe(true);
}, 240_000);
