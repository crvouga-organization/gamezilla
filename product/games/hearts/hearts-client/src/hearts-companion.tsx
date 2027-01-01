import { plural, t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import type { GameCompanionTip } from '@platform/turn-game-shared/game-presentation';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import {
  cardLabel,
  cardPoints,
  JACK_OF_DIAMONDS,
  QUEEN_OF_SPADES,
} from '@product/hearts-shared/card-values';
import {
  type Card,
  parseCards,
  RANKS,
  rankOf,
  type Suit,
  suitOf,
} from '@product/hearts-shared/hearts-cards';
import {
  decodeHearts,
  type HeartsPosition,
  positionRules,
} from '@product/hearts-shared/hearts-position';
import { currentTrick, seatToPlay } from '@product/hearts-shared/hearts-tricks';
import { legalCards } from '@product/hearts-shared/legal-play';
import {
  passDirection,
  seatAfter,
  seatOfSide,
  sideOfSeat,
} from '@product/hearts-shared/seating';
import { cardName, heartsSeatName, suitName } from './hearts-copy';
import { type ActiveTrick, activeTrick } from './hearts-guide';

function passing(game: HeartsPosition): string {
  const dir =
    positionRules(game).passing === 'none' ? 'hold' : passDirection(game.deal);
  switch (dir) {
    case 'right':
      return t`Passing right. Which high cards would leave you stuck taking tricks?`;
    case 'across':
      return t`Passing across. Keep a low card in each long suit for a safe exit.`;
    default:
      return t`Passing left. Can you pass away a whole suit?`;
  }
}

function showedVoid(game: HeartsPosition): GameCompanionTip | null {
  const trick = currentTrick(game);
  const lead = trick?.cards[0];
  if (!trick || !lead) return null;
  const suit = suitOf(lead);
  const offSuit = trick.cards.findIndex((card) => suitOf(card) !== suit);
  if (offSuit < 0) return null;
  const player = heartsSeatName(sideOfSeat(seatAfter(trick.leader, offSuit)));
  const name = suitName(suit);
  return {
    topic: 'heartsVoid',
    mood: 'curious',
    message: t`${player} is out of ${name}. Lead that suit and they can discard anything.`,
  };
}

function leading(game: HeartsPosition): GameCompanionTip {
  const clue = showedVoid(game);
  if (clue) return clue;
  const played = game.plays.filter((card) => suitOf(card) === 'H').length;
  if (played > 0 && played < RANKS.length) {
    const left = plural(RANKS.length - played, {
      one: '# heart',
      other: '# hearts',
    });
    return {
      topic: 'heartsBroken',
      mood: 'curious',
      message: t`${left} left in play. Who might still have a low one?`,
    };
  }
  return {
    topic: 'heartsLead',
    mood: 'thinking',
    quiet: true,
    message:
      game.plays.length === 0 && !positionRules(game).rotateLead
        ? t`Lead the two of clubs and watch who runs short.`
        : t`A low lead gives someone else a chance to take the trick.`,
  };
}

function highest(cards: readonly Card[]): Card | undefined {
  return cards.reduce<Card | undefined>(
    (best, card) =>
      best === undefined || rankOf(card) > rankOf(best) ? card : best,
    undefined
  );
}

function discarding(suit: Suit, legal: readonly Card[]): GameCompanionTip {
  const name = suitName(suit);
  const card = cardLabel(
    legal.find((held) => held === QUEEN_OF_SPADES) ??
      highest(legal.filter((held) => suitOf(held) === 'H')) ??
      present(highest(legal), 'a card to discard')
  );
  return {
    topic: 'heartsDiscard',
    mood: 'pleased',
    message: t`You have no ${name}, so this trick can't be yours. ${card} is a good card to let go.`,
  };
}

function costly(
  { suit, high, points }: ActiveTrick,
  follow: readonly Card[] | null
): GameCompanionTip {
  const winning = cardLabel(high);
  const stake = plural(points, { one: '# point', other: '# points' });
  const stuck = follow?.every((card) => rankOf(card) > rankOf(high)) ?? false;
  const name = suitName(suit);
  return {
    topic: 'heartsRisk',
    mood: 'concerned',
    urgent: true,
    message: stuck
      ? t`${winning} is taking ${stake}, and all your ${name} are higher.`
      : t`${winning} is taking ${stake}. Can you play below it?`,
  };
}

function lastCardAdvice(high: Card, follow: readonly Card[]): string {
  const winning = cardLabel(high);
  const queen = cardLabel(QUEEN_OF_SPADES);
  if (follow.includes(QUEEN_OF_SPADES)) {
    if (rankOf(QUEEN_OF_SPADES) < rankOf(high))
      return t`${winning} beats ${queen}, so you can let go of your queen now.`;
    if (follow.length === 1)
      return t`${queen} is your only spade, so it has to go here.`;
  }
  const safe = cardLabel(
    present(
      highest(follow.filter((card) => card !== QUEEN_OF_SPADES)),
      'a card that follows suit'
    )
  );
  return t`You play last and no points are down. ${safe} is a safe high card to use up.`;
}

function bonusTip(
  trick: ActiveTrick,
  legal: readonly Card[] | null
): GameCompanionTip | null {
  if (!trick.rules.jackOfDiamonds || !legal) return null;
  const takes = (card: Card) =>
    suitOf(card) === trick.suit && rankOf(card) > rankOf(trick.high);
  const net = (card: Card) => trick.points + cardPoints(card, trick.rules);
  if (legal.includes(JACK_OF_DIAMONDS) && !takes(JACK_OF_DIAMONDS)) {
    const spare = legal.some(
      (card) => card !== JACK_OF_DIAMONDS && (!takes(card) || net(card) <= 0)
    );
    if (spare || legal.length === 1)
      return {
        topic: 'heartsDiscard',
        mood: 'thinking',
        message: spare
          ? t`Keep the jack of diamonds for a trick you can win. It would give another player the bonus here.`
          : t`The jack of diamonds is your only legal card. The trick winner gets the bonus.`,
      };
  }
  if (!trick.last) return null;
  const best = legal
    .filter((card) => takes(card) && net(card) < 0)
    .sort((a, b) => net(a) - net(b) || rankOf(a) - rankOf(b))[0];
  if (!best) return null;
  const card = cardName(best);
  const saving = plural(-net(best), { one: '# point', other: '# points' });
  return {
    topic: 'heartsLast',
    mood: 'pleased',
    message: t`${card} wins this trick and takes ${saving} off your score.`,
  };
}

function following(
  trick: ActiveTrick,
  legal: readonly Card[] | null
): GameCompanionTip {
  const bonus = bonusTip(trick, legal);
  if (bonus) return bonus;
  const { suit, high, points, last } = trick;
  const follow = legal?.filter((card) => suitOf(card) === suit) ?? null;
  if (legal !== null && follow?.length === 0) return discarding(suit, legal);
  if (points > 0) return costly(trick, follow);
  if (last && points === 0 && follow !== null)
    return {
      topic: 'heartsLast',
      mood: 'calm',
      quiet: true,
      message: lastCardAdvice(high, follow),
    };
  const name = suitName(suit);
  const winning = cardLabel(high);
  return {
    topic: 'heartsFollow',
    mood: 'calm',
    quiet: true,
    message: t`Follow ${name} if you can. ${winning} is winning so far.`,
  };
}

function legalFrom(
  game: HeartsPosition,
  viewer: GameSide,
  hand: string | null | undefined
): readonly Card[] | null {
  const held = hand ? parseCards(hand) : null;
  if (held === null) return null;
  const legal = legalCards(game, seatOfSide(viewer), held);
  return legal.length > 0 ? legal : null;
}

export function heartsCompanionTip(
  position: string,
  viewer: GameSide,
  hand?: string | null
): GameCompanionTip | null {
  const game = decodeHearts(position);
  if (!game || game.phase === 'done' || game.phase === 'moon') return null;
  if (game.phase === 'pass')
    return {
      topic: 'heartsPass',
      mood: 'thinking',
      quiet: true,
      message: passing(game),
    };
  if (seatToPlay(game) !== seatOfSide(viewer)) return null;
  const trick = activeTrick(game);
  return trick
    ? following(trick, legalFrom(game, viewer, hand))
    : leading(game);
}
