import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  gamePreferences,
  preferencesGroup,
} from '@product/game-menu-client/game-preferences';
import type { GameSettings } from '@product/game-menu-client/game-settings';

const hearts = gamePreferences('hearts');

export const heartsPreferences = {
  highFirst: hearts.toggle('high-first', {
    title: () => t`High cards first`,
    caption: () => t`Sort each suit from ace to two.`,
    default: false,
  }),
  diamondDeck: hearts.toggle('diamond-deck', {
    title: () => t`Diamond deck`,
    caption: () => t`Use framed cards and a patterned trick pile.`,
    default: false,
  }),
  guide: hearts.toggle('guide', {
    title: () => t`Table guide`,
    caption: () =>
      t`Review your pass, see who’s winning the trick and track points and missing suits.`,
    default: false,
  }),
  forced: hearts.toggle('forced', {
    title: () => t`Play forced cards automatically`,
    caption: () => t`Play the only legal card unless confirmation is on.`,
    default: false,
  }),
  penaltyMarks: hearts.toggle('penalty-marks', {
    title: () => t`Penalty points on cards`,
    caption: () => t`Mark each heart and the queen of spades with its points.`,
    default: true,
  }),
  dealPoints: hearts.toggle('deal-points', {
    title: () => t`Points this deal at each seat`,
    caption: () => t`Show the points each player has taken this deal.`,
    default: true,
  }),
  playableFirst: hearts.toggle('playable-first', {
    title: () => t`Playable cards first`,
    caption: () => t`Move the cards you cannot play to the end of your hand.`,
    default: true,
  }),
  confirmPlay: hearts.toggle('confirm-play', {
    title: () => t`Confirm before playing a card`,
    caption: () => t`Tap a card to pick it, then tap its place on the table.`,
    default: false,
  }),
};

export const heartsSettings: GameSettings = {
  caption: () => <Trans>Cards, hand and confirmations</Trans>,
  rows: [
    {
      key: 'table',
      title: () => <Trans>Table</Trans>,
      caption: () => <Trans>What the cards and seats show</Trans>,
      opens: preferencesGroup([
        heartsPreferences.diamondDeck,
        heartsPreferences.guide,
        heartsPreferences.penaltyMarks,
        heartsPreferences.dealPoints,
      ]),
    },
    {
      key: 'hand',
      title: () => <Trans>Your hand</Trans>,
      caption: () => <Trans>How cards are ordered and played</Trans>,
      opens: preferencesGroup([
        heartsPreferences.highFirst,
        heartsPreferences.playableFirst,
        heartsPreferences.confirmPlay,
        heartsPreferences.forced,
      ]),
    },
  ],
};
