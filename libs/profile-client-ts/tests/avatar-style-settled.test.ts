import { expect, test } from 'bun:test';
import {
  avatarStyleSettled,
  prefetchAvatarStyles,
  renderAvatarSvg,
} from '@libs/profile-client-ts/avatar-style';
import { createDefaultAvatarConfig } from '@libs/profile-shared-ts/avatar-config';
import {
  DEFAULT_STYLE_KEY,
  loadAvatarStyle,
} from '@libs/profile-shared-ts/dicebear-styles';
import { createRoot } from 'solid-js';

test('avatarStyleSettled waits until the SVG renderer is also loaded so renderAvatarSvg is ready immediately', async () => {
  await loadAvatarStyle(DEFAULT_STYLE_KEY);
  const settledBeforeRenderer = createRoot((dispose) => {
    const value = avatarStyleSettled(DEFAULT_STYLE_KEY);
    dispose();
    return value;
  });
  expect(settledBeforeRenderer).toBe(false);

  await prefetchAvatarStyles();
  const settledAfterRenderer = createRoot((dispose) => {
    const value = avatarStyleSettled(DEFAULT_STYLE_KEY);
    dispose();
    return value;
  });
  expect(settledAfterRenderer).toBe(true);
  expect(renderAvatarSvg(createDefaultAvatarConfig('alice'), 96)).toContain(
    '<svg'
  );
});
