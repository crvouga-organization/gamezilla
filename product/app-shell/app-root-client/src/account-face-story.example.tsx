import { funEmoji } from '@dicebear/collection';
import { createAvatar } from '@dicebear/core';
import type { GlobalMenuIdentity } from '@product/app-env-client/global-menu-identity-context';
import {
  Portrait,
  type PortraitPurpose,
} from '@platform/ui-semantic-client/semantic-identity';
import type { JSX } from '@solidjs/web';

export function storyAccountFace(purpose: PortraitPurpose): JSX.Element {
  const svg = createAvatar(funEmoji, {
    seed: '5a1e0000-0000-4000-8000-000000000001',
    size: 96,
    mouth: ['cute'],
    eyes: ['plain'],
    randomizeIds: true,
  }).toString();
  return <Portrait purpose={purpose} subject="artwork" artwork={() => svg} />;
}

export const STORY_SIGNED_IN_IDENTITY: GlobalMenuIdentity = {
  usernameLabel: '@avery',
  email: 'avery@example.test',
  avatar: storyAccountFace,
};
