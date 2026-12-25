import { DeviceAvatar } from '@libs/profile-client-ts/device-avatar';
import { parseAvatarConfig } from '@libs/profile-shared-ts/avatar-config';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Identity,
  type IdentityPurpose,
  type PortraitPurpose,
} from '@pkgs/ui-semantic-client-ts/semantic-identity';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type SpacePerson = {
  readonly id: string;
  readonly name: string;
  readonly avatarConfig: string | null;
  readonly bot: boolean;
};

/** A person's avatar; nothing when the person is not known yet. */
export function SpacePersonAvatar(props: {
  readonly person: SpacePerson | null;
  readonly purpose: PortraitPurpose;
}): JSX.Element {
  return (
    <Show when={props.person}>
      {(person) => (
        <DeviceAvatar
          avatarConfig={parseAvatarConfig(person().avatarConfig)}
          seedFallback={person().id}
          name={person().name}
          purpose={props.purpose}
        />
      )}
    </Show>
  );
}

export function SpacePersonName(props: {
  readonly person: SpacePerson | null;
  readonly purpose?: IdentityPurpose;
  readonly testId?: string | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.person}>
      {(person) => (
        <Identity
          name={person().name.trim() === '' ? t`Guest` : person().name}
          purpose={props.purpose}
          automationId={person().bot ? person().id : undefined}
          testId={props.testId}
        />
      )}
    </Show>
  );
}
