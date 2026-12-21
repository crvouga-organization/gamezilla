import { expect, test } from 'bun:test';
import {
  allowedChoicesForLoadedStyle,
  approvedChoices,
} from '@libs/profile-shared-ts/avatar-choices';
import {
  AVATAR_STYLE_CHOICES,
  approvedChoicesForStyle,
} from '@libs/profile-shared-ts/avatar-style-choices';
import {
  loadAvatarStyle,
  STYLE_KEYS,
} from '@libs/profile-shared-ts/dicebear-styles';

test('static avatar style choice table matches every DiceBear style schema', async () => {
  for (const key of STYLE_KEYS) {
    const style = await loadAvatarStyle(key);
    expect(AVATAR_STYLE_CHOICES[key]).toEqual(
      allowedChoicesForLoadedStyle(style)
    );
  }
});

test('approvedChoicesForStyle matches approvedChoices without loading art', async () => {
  const funEmoji = await loadAvatarStyle('funEmoji');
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
