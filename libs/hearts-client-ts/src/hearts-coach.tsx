import {
  type Card,
  cardLabel,
  cardPoints,
  rankOf,
  suitOf,
} from '@libs/hearts-shared-ts/hearts-cards';
import {
  decodeHearts,
  type HeartsPosition,
  seatOfSide,
} from '@libs/hearts-shared-ts/hearts-position';
import {
  currentTrick,
  heartsBroken,
  seatToPlay,
} from '@libs/hearts-shared-ts/hearts-tricks';
import { plural, t } from '@lingui/core/macro';
import type { GameCoachTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { suitName } from './hearts-copy';

function leading(game: HeartsPosition): GameCoachTip {
  if (heartsBroken(game))
    return {
      topic: 'heartsBroken',
      mood: 'curious',
      message: t`Hearts are open. Would a low heart leave someone else taking the trick?`,
    };
  return {
    topic: 'heartsLead',
    mood: 'thinking',
    message:
      game.plays.length === 0
        ? t`Start with the two of clubs. Watch who runs out of clubs.`
        : t`A low lead gives someone else a chance to take the trick.`,
  };
}

function following(
  game: HeartsPosition,
  cards: readonly Card[],
  lead: Card
): GameCoachTip {
  const suit = suitName(suitOf(lead));
  const points = cards.reduce(
    (sum, card) => sum + cardPoints(card, game.format),
    0
  );
  const high = cardLabel(
    cards.reduce(
      (best, card) =>
        suitOf(card) === suitOf(lead) && rankOf(card) > rankOf(best)
          ? card
          : best,
      lead
    )
  );
  if (points > 0) {
    const stake = plural(points, { one: '# point', other: '# points' });
    return {
      topic: 'heartsRisk',
      mood: 'concerned',
      urgent: true,
      message: t`${high} is taking ${stake}. Can you play below it?`,
    };
  }
  return {
    topic: 'heartsFollow',
    mood: 'calm',
    message:
      cards.length === 3
        ? t`Last to play. Can you shed a high card without beating ${high}?`
        : t`Follow ${suit} if you can. ${high} is winning so far.`,
  };
}

export function heartsCoachTip(
  position: string,
  viewer: GameSide
): GameCoachTip | null {
  const game = decodeHearts(position);
  if (!game || game.phase === 'done') return null;
  if (game.phase === 'pass')
    return {
      topic: 'heartsPass',
      mood: 'thinking',
      message: t`Can you pass away a whole suit? That gives you options later.`,
    };
  if (seatToPlay(game) !== seatOfSide(viewer)) return null;
  const cards = currentTrick(game)?.cards ?? [];
  const lead = cards[0];
  return lead === undefined || cards.length === 4
    ? leading(game)
    : following(game, cards, lead);
}
