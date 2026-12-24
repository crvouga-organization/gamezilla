import * as loaders from '@dicebear/collection/async';
import type { Style } from '@dicebear/core';
import {
  DEFAULT_STYLE_KEY,
  isStyleKey,
  STYLE_KEYS,
  type StyleKey,
  styleKeyOrDefault,
  styleLabel,
} from './avatar-style-keys';

export {
  DEFAULT_STYLE_KEY,
  isStyleKey,
  STYLE_KEYS,
  type StyleKey,
  styleKeyOrDefault,
  styleLabel,
};

const EVERY_STYLE_LISTED: Exclude<keyof typeof loaders, StyleKey> extends never
  ? true
  : never = true;
void EVERY_STYLE_LISTED;

const EVERY_LISTED_STYLE_SUPPORTED: Exclude<
  StyleKey,
  keyof typeof loaders
> extends never
  ? true
  : never = true;
void EVERY_LISTED_STYLE_SUPPORTED;

export type AvatarStyle = Style<Record<string, unknown>>;

const loaded = new Map<StyleKey, AvatarStyle>();
const loading = new Map<StyleKey, Promise<AvatarStyle>>();

export function loadedAvatarStyle(key: string): AvatarStyle | undefined {
  return loaded.get(styleKeyOrDefault(key));
}

function isAvatarStyle(value: unknown): value is AvatarStyle {
  return (
    typeof value === 'object' &&
    value !== null &&
    'create' in value &&
    typeof value.create === 'function'
  );
}

export function loadAvatarStyle(key: string): Promise<AvatarStyle> {
  const styleKey = styleKeyOrDefault(key);
  const ready = loaded.get(styleKey);
  if (ready !== undefined) return Promise.resolve(ready);
  const pending = loading.get(styleKey);
  if (pending !== undefined) return pending;
  const load: () => Promise<unknown> = loaders[styleKey];
  const started = load()
    .then((style) => {
      if (!isAvatarStyle(style)) {
        throw new TypeError(
          `DiceBear loader for ${styleKey} returned no style`
        );
      }
      loaded.set(styleKey, style);
      return style;
    })
    .finally(() => {
      loading.delete(styleKey);
    });
  loading.set(styleKey, started);
  return started;
}

const PREFETCH_BATCH = 4;

export async function loadAllAvatarStyles(): Promise<void> {
  const batches = Math.ceil(STYLE_KEYS.length / PREFETCH_BATCH);
  for (let batch = 0; batch < batches; batch++) {
    const i = batch * PREFETCH_BATCH;
    await Promise.allSettled(
      STYLE_KEYS.slice(i, i + PREFETCH_BATCH).map((key) => loadAvatarStyle(key))
    );
  }
}
