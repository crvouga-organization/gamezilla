import { expect, test } from 'bun:test';
import {
  prefetchAvatarStyles,
  renderAvatarSvg,
} from '@libs/profile-client-ts/avatar-style';
import { createDefaultAvatarConfig } from '@libs/profile-shared-ts/avatar-config';
import {
  DEFAULT_STYLE_KEY,
  loadAvatarStyle,
  loadedAvatarStyle,
  STYLE_KEYS,
} from '@libs/profile-shared-ts/dicebear-styles';

test('prefetch warms the default portrait and leaves other artwork on demand', async () => {
  const cold = STYLE_KEYS.filter(
    (key) => key !== DEFAULT_STYLE_KEY && !loadedAvatarStyle(key)
  );
  await prefetchAvatarStyles();
  expect(loadedAvatarStyle(DEFAULT_STYLE_KEY)).toBeDefined();
  expect(cold.filter((key) => loadedAvatarStyle(key))).toEqual([]);

  const config = { style: 'bottts', seed: 'guest', options: {} };
  await loadAvatarStyle(config.style);
  expect(renderAvatarSvg(config, 96)).toContain('<svg');
});

test('remounted portraits reuse the same image until the picture changes', async () => {
  await prefetchAvatarStyles();
  const config = createDefaultAvatarConfig('alice');
  const first = renderAvatarSvg(config, 96);
  expect(first).toContain('width="96"');
  expect(renderAvatarSvg(createDefaultAvatarConfig('alice'), 96)).toBe(first);
  expect(renderAvatarSvg(config, 48)).toContain('width="48"');
  expect(renderAvatarSvg({ ...config, seed: 'bob' }, 96)).not.toBe(first);
  config.options['mouth'] = ['cute'];
  expect(renderAvatarSvg(config, 96)).not.toBe(first);
});
