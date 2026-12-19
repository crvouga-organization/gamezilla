import { createAvatar } from '@dicebear/core';
import { approvedChoices } from './avatar-choices';
import type { AvatarConfig } from './avatar-config';
import type { AvatarStyle } from './dicebear-styles';

export function profileAvatarSvg(
  style: AvatarStyle,
  config: AvatarConfig,
  size: number
): string {
  const options = approvedChoices(style, config.options);
  if (config.style === 'initials') options['chars'] = 2;
  return createAvatar(style, {
    ...options,
    seed: config.seed,
    size,
    randomizeIds: true,
  }).toString();
}
