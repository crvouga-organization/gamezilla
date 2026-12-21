import { expect, test } from 'bun:test';
import * as loaders from '@dicebear/collection/async';
import {
  allowedChoicesForLoadedStyle,
  approvedChoices,
} from '@libs/profile-shared-ts/avatar-choices';
import {
  AVATAR_STYLE_CHOICES,
  approvedChoicesForStyle,
} from '@libs/profile-shared-ts/avatar-style-choices';
import {
  type AvatarStyle,
  STYLE_KEYS,
  type StyleKey,
} from '@libs/profile-shared-ts/dicebear-styles';

function isAvatarStyle(value: unknown): value is AvatarStyle {
  return (
    typeof value === 'object' &&
    value !== null &&
    'create' in value &&
    typeof value.create === 'function'
  );
}

async function loadUncachedStyle(key: StyleKey): Promise<AvatarStyle> {
  const style: unknown = await loaders[key]();
  if (!isAvatarStyle(style)) {
    throw new TypeError(`DiceBear loader for ${key} returned no style`);
  }
  return style;
}

test('static avatar style choice table matches every DiceBear style schema', async () => {
  for (const key of STYLE_KEYS) {
    const style = await loadUncachedStyle(key);
    expect(AVATAR_STYLE_CHOICES[key]).toEqual(
      allowedChoicesForLoadedStyle(style)
    );
  }
});

test('approvedChoicesForStyle matches approvedChoices without loading art', async () => {
  const funEmoji = await loadUncachedStyle('funEmoji');
  const sample = {
    eyes: ['wink', 'cute'],
    mouth: ['smileLol'],
    backgroundColor: ['b6e3f4'],
    unknownField: ['ignored'],
  };
  expect(approvedChoicesForStyle('funEmoji', sample)).toEqual(
    approvedChoices(funEmoji, sample)
  );
});
