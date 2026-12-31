import * as loaders from '@dicebear/collection/async';
import type { Style } from '@dicebear/core';
import { present } from '@platform/assert-shared/present';
import { type Deferred, deferredModule } from '@platform/async-shared/deferred';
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

function isAvatarStyle(value: unknown): value is AvatarStyle {
  return (
    typeof value === 'object' &&
    value !== null &&
    'create' in value &&
    typeof value.create === 'function'
  );
}

export async function fetchAvatarStyle(key: StyleKey): Promise<AvatarStyle> {
  const load: () => Promise<unknown> = loaders[key];
  const style = await load();
  if (!isAvatarStyle(style))
    throw new TypeError(`DiceBear loader for ${key} returned no style`);
  return style;
}

const STYLES: ReadonlyMap<StyleKey, Deferred<AvatarStyle>> = new Map(
  STYLE_KEYS.map((key) => [key, deferredModule(() => fetchAvatarStyle(key))])
);

export function styleNamed(key: string): Deferred<AvatarStyle> {
  const known = styleKeyOrDefault(key);
  return present(STYLES.get(known), 'every style that is listed');
}

export function loadedAvatarStyle(key: string): AvatarStyle | undefined {
  return styleNamed(key).peek();
}

export function loadAvatarStyle(key: string): Promise<AvatarStyle> {
  return styleNamed(key).load();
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
