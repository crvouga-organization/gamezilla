import { expect, test } from 'bun:test';
import {
  createAppModeration,
  SHIPPED_TEAM_RULES,
} from '@product/moderation-shared/policy';
import { createDefaultAvatarConfig } from '@product/profile-shared/avatar-config';
import { avatarConfigJson } from '@product/profile-shared/avatar-mutation-argument';
import { generateRandomUsername } from '@product/profile-shared/username-generator';

test('never assign an unchecked fallback when every name was refused', () => {
  expect(() =>
    generateRandomUsername({ checkWrite: () => ({ allowed: false }) }, 'seed')
  ).toThrow('allowed username');
});

test('avatars accept artwork settings and reject arbitrary nested data', async () => {
  const config = createDefaultAvatarConfig('player');
  const rules = createAppModeration(SHIPPED_TEAM_RULES);
  const save = (input: Parameters<typeof avatarConfigJson>[0]) =>
    avatarConfigJson(input, rules, 'player');
  await expect(save({ ...config, seed: 'send nudes' })).rejects.toThrow(
    'Avatar configuration'
  );
  expect(await save(config)).toContain('funEmoji');
  expect(
    await save({ ...config, style: 'initials', options: { chars: 50 } })
  ).toContain('"chars":2');
  for (const options of [
    { eyes: ['madeUpOption'] },
    { metadata: ['message'] },
    { eyes: { custom: 'message' } },
    { mouth: ['https://example.com'] },
    { eyes: ['x'.repeat(65)] },
  ]) {
    await expect(save({ ...config, options })).rejects.toThrow(
      'Avatar configuration'
    );
  }
  await expect(save({ ...config, style: 'unknown' })).rejects.toThrow(
    'Avatar configuration'
  );
});
