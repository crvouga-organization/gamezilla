import { expect, test } from 'bun:test';
import * as loaders from '@dicebear/collection/async';
import {
  allowedChoicesForLoadedStyle,
  approvedChoices,
} from '@product/profile-shared/avatar-choices';
import {
  AVATAR_STYLE_CHOICES,
  approvedChoicesForStyle,
} from '@product/profile-shared/avatar-style-choices';
import {
  type AvatarStyle,
  STYLE_KEYS,
  type StyleKey,
} from '@product/profile-shared/dicebear-styles';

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

test('only enumerated string choices and background defaults reach the avatar', async () => {
  const style = await loadUncachedStyle('funEmoji');
  const choices = allowedChoicesForLoadedStyle({
    ...style,
    schema: {
      properties: {
        eyes: { type: 'array', items: { enum: ['wink', 'cute'] } },
        mixed: { type: 'array', items: { enum: ['wink', 1] } },
        seed: { type: 'array', items: { enum: ['override'] } },
        scale: { type: 'integer', default: 50 },
        angles: { type: 'array', items: { type: 'integer', enum: ['45'] } },
        hairColor: {
          type: 'array',
          items: { type: 'string', pattern: '[a-fA-F0-9]', enum: ['ffaa00'] },
        },
        backgroundColor: {
          type: 'array',
          items: { type: 'string', pattern: '[a-fA-F0-9]', enum: ['abcdef'] },
          default: ['ffeeaa'],
        },
      },
    },
  });
  expect(choices['eyes']).toEqual(['wink', 'cute']);
  expect(choices['backgroundColor']).toEqual(['ffeeaa']);
  for (const key of ['mixed', 'seed', 'scale', 'angles', 'hairColor'])
    expect(choices[key]).toBeUndefined();
});
