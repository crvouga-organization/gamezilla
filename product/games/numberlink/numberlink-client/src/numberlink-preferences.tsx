import { t } from '@lingui/core/macro';
import {
  gamePreferences,
  preferencesGroup,
} from '@product/game-menu-client/game-preferences';
import type { GameSettings } from '@product/game-menu-client/game-settings';

const numberlink = gamePreferences('numberlink');

export const finishAtEndPreference = numberlink.toggle('finish-at-end', {
  title: () => t`Finish a path at its end`,
  caption: () =>
    t`Lock a path in as soon as it reaches its matching number, without lifting your finger.`,
  default: false,
});

export const showCutPathsPreference = numberlink.toggle('show-cut-paths', {
  title: () => t`Show paths a stroke would cut`,
  caption: () =>
    t`A faint ghost marks the part of another path that your stroke would cut off.`,
  default: true,
});

export const flashBlockedPreference = numberlink.toggle('flash-blocked', {
  title: () => t`Flash blocked cells`,
  caption: () => t`A cell flashes when your stroke cannot enter it.`,
  default: true,
});

export const numberlinkSettings: GameSettings = {
  caption: () => t`Drawing and feedback`,
  rows: [
    {
      key: 'drawing',
      title: () => t`Drawing`,
      caption: () => t`How a path finishes`,
      opens: preferencesGroup([finishAtEndPreference]),
    },
    {
      key: 'feedback',
      title: () => t`Feedback`,
      caption: () => t`What the board shows while you draw`,
      opens: preferencesGroup([showCutPathsPreference, flashBlockedPreference]),
    },
  ],
};
