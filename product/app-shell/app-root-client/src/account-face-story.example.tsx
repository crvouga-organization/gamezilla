import type { PortraitPurpose } from '@platform/ui-semantic-client/semantic-identity';
import { DinosaurPortrait } from '@platform/ui-semantic-client/semantic-portrait';
import type { GlobalMenuIdentity } from '@product/app-env-client/global-menu-identity-context';
import { NEUTRAL_DINOSAUR } from '@product/permissions-shared/dinosaur';
import type { JSX } from '@solidjs/web';

export function storyAccountFace(purpose: PortraitPurpose): JSX.Element {
  return <DinosaurPortrait purpose={purpose} look={NEUTRAL_DINOSAUR} />;
}

export const STORY_SIGNED_IN_IDENTITY: GlobalMenuIdentity = {
  usernameLabel: '@avery',
  email: 'avery@example.test',
  avatar: storyAccountFace,
};
