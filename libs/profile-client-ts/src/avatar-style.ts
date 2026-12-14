import type { AvatarConfig } from '@libs/profile-shared-ts/avatar-config';
import type { AvatarStyle } from '@libs/profile-shared-ts/dicebear-styles';
import {
  DEFAULT_STYLE_KEY,
  loadAvatarStyle,
  loadedAvatarStyle,
  styleKeyOrDefault,
} from '@libs/profile-shared-ts/dicebear-styles';
import { deferredModule } from '@pkgs/async-root-client-ts/deferred-component';
import { createBoundedCache } from '@pkgs/cache-shared-ts/bounded-cache';
import { type Accessor, createRoot, createSignal } from 'solid-js';

const AVATAR_RENDERER = deferredModule(
  () => import('@libs/profile-shared-ts/profile-dicebear')
);

const arrivals = new WeakMap<Promise<unknown>, Accessor<boolean>>();
function awaitArtwork(asset: Promise<unknown>, styleKey?: string) {
  let ready = arrivals.get(asset);
  if (!ready) {
    const [settled, finish] = createRoot(() => createSignal(false));
    ready = settled;
    arrivals.set(asset, ready);
    void asset.then(
      () => finish(true),
      () => {
        if (styleKey === undefined) return;
        unavailable.set(styleKey, true);
        finish(true);
      }
    );
  }
  ready();
}

const unavailable = createBoundedCache<string, true>(64);
const portraitImages = createBoundedCache<string, string>(128);

export function avatarStyle(key: string): AvatarStyle | undefined {
  const style = loadedAvatarStyle(key);
  const id = styleKeyOrDefault(key);
  if (style === undefined && !unavailable.has(id)) {
    awaitArtwork(loadAvatarStyle(id), id);
  }
  return style;
}

export function avatarStyleSettled(key: string): boolean {
  return (
    avatarStyle(key) !== undefined || unavailable.has(styleKeyOrDefault(key))
  );
}

export function renderAvatarSvg(
  config: AvatarConfig,
  size: number
): string | undefined {
  const style = avatarStyle(config.style);
  const renderer = AVATAR_RENDERER.peek();
  if (renderer === undefined) {
    awaitArtwork(AVATAR_RENDERER.load());
  }
  if (style === undefined || renderer === undefined) return undefined;
  const key = JSON.stringify([size, config.style, config.seed, config.options]);
  const cached = portraitImages.get(key);
  if (cached !== undefined) return cached;
  const svg = renderer.profileAvatarSvg(style, config, size);
  portraitImages.set(key, svg);
  return svg;
}

export async function prefetchAvatarStyles(): Promise<void> {
  await Promise.all([
    loadAvatarStyle(DEFAULT_STYLE_KEY),
    AVATAR_RENDERER.load(),
  ]);
}
