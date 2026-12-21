import {
  type ContentRules,
  MutationError,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import * as z from 'zod';
import { parseAvatarConfig, serializeAvatarConfig } from './avatar-config';
import { approvedChoicesForStyle } from './avatar-style-choices';
import { isStyleKey } from './avatar-style-keys';

export const avatarConfigArg = z.union([
  z.string(),
  z.record(z.string(), z.unknown()),
]);

function validSeed(seed: string, ownerId: string, rules: ContentRules) {
  return (
    seed.length <= 128 &&
    (seed === ownerId || rules.checkWrite('username', seed).allowed) &&
    !/[\p{Cc}\p{Cf}]/u.test(seed)
  );
}

export function avatarConfigJson(
  value: z.infer<typeof avatarConfigArg>,
  rules: ContentRules,
  ownerId: string
): Promise<string> {
  return new Promise<string>((resolve) => {
    const avatarConfig = parseAvatarConfig(value);
    if (
      avatarConfig === null ||
      !isStyleKey(avatarConfig.style) ||
      !validSeed(avatarConfig.seed, ownerId, rules) ||
      JSON.stringify(avatarConfig.options).length > 8192
    ) {
      throw new MutationError(
        'INVALID_AVATAR_CONFIG',
        'Avatar configuration is invalid.'
      );
    }
    const options = { ...avatarConfig.options };
    if (avatarConfig.style === 'initials') delete options['chars'];
    if (Object.keys(options).length > 0) {
      const choices = approvedChoicesForStyle(avatarConfig.style, options);
      if (Object.keys(choices).length !== Object.keys(options).length)
        throw new MutationError(
          'INVALID_AVATAR_CONFIG',
          'Avatar configuration is invalid.'
        );
      avatarConfig.options = choices;
    }
    if (avatarConfig.style === 'initials') {
      avatarConfig.options = { ...avatarConfig.options, chars: 2 };
    }
    resolve(serializeAvatarConfig(avatarConfig));
  });
}
