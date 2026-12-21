import { expect, test } from 'bun:test';
import {
  avatarStyleSettled,
  renderAvatarSvg,
} from '@libs/profile-client-ts/avatar-style';
import {
  loadedAvatarStyle,
  STYLE_KEYS,
} from '@libs/profile-shared-ts/dicebear-styles';
import { createEffect, createRoot } from 'solid-js';

test('avatarStyleSettled stays false until both the style and SVG renderer are ready', async () => {
  const cold = STYLE_KEYS.find((key) => !loadedAvatarStyle(key));
  expect(cold).toBeDefined();
  if (cold === undefined) return;

  const ready = Promise.withResolvers<string | undefined>();
  const dispose = createRoot((stop) => {
    let sawPending = false;
    createEffect(
      () => avatarStyleSettled(cold),
      (settled) => {
        if (!settled) {
          sawPending = true;
          return;
        }
        expect(sawPending).toBe(true);
        ready.resolve(
          renderAvatarSvg({ style: cold, seed: 'alice', options: {} }, 96)
        );
      }
    );
    return stop;
  });

  try {
    const svg = await ready.promise;
    expect(svg).toContain('<svg');
  } finally {
    dispose();
  }
});
