import type { AvatarConfig } from '@product/profile-shared/avatar-config';
import { resolveAvatarSeed } from '@product/profile-shared/avatar-config';
import {
  Portrait,
  type PortraitPurpose,
} from '@platform/ui-semantic-client/semantic-identity';
import type { JSX } from '@solidjs/web';

import { renderAvatarSvg } from './avatar-style';

export type ProfileDiceBearAvatarProps = {
  config: AvatarConfig;
  /** Profile or host `entityId` when `config.seed` is empty (legacy / in-editor). */
  fallbackSeed?: string | undefined;
  purpose: PortraitPurpose;
};

/**
 * Generates a DiceBear SVG from a stored {@link AvatarConfig} and renders
 * it inside the shared portrait. Until the style's art has
 * loaded the avatar is its empty circle.
 */
export function ProfileDiceBearAvatar(
  props: ProfileDiceBearAvatarProps
): JSX.Element {
  const artwork = (resolution: number) =>
    renderAvatarSvg(
      {
        style: props.config.style,
        seed: resolveAvatarSeed(props.config, props.fallbackSeed ?? ''),
        options: props.config.options,
      },
      resolution
    );
  return (
    <Portrait purpose={props.purpose} subject="artwork" artwork={artwork} />
  );
}
