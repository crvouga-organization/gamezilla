import {
  Portrait,
  type PortraitPurpose,
} from '@platform/ui-semantic-client/semantic-identity';
import type { AvatarConfig } from '@product/profile-shared/avatar-config';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { ProfileDiceBearAvatar } from './public-profile-dicebear-avatar';

export type DeviceAvatarProps = {
  avatarConfig: AvatarConfig | null;
  /** Profile or member `entityId` for legacy empty `config.seed` only. */
  seedFallback: string;
  purpose: PortraitPurpose;
  /**
   * The name others see, when known. Without a persisted avatar the face
   * shows its initials on a plate tinted by `seedFallback`, so people without
   * pictures still read apart.
   */
  name?: string | null | undefined;
};

/**
 * Renders a profile avatar: without a persisted config (e.g. not synced) the
 * person's tinted initials when `name` is known, else the person
 * placeholder; otherwise the persisted DiceBear avatar. Uses
 * `seedFallback` only when persisted config has an empty legacy seed.
 */
export function DeviceAvatar(props: DeviceAvatarProps): JSX.Element {
  return (
    <Show
      when={props.avatarConfig}
      keyed
      fallback={
        <Portrait
          subject="person"
          purpose={props.purpose}
          name={props.name}
          id={props.seedFallback}
        />
      }
    >
      {(config) => (
        <ProfileDiceBearAvatar
          config={config}
          fallbackSeed={props.seedFallback}
          purpose={props.purpose}
        />
      )}
    </Show>
  );
}
