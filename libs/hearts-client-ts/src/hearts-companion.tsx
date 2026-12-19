import {
  type Card,
  cardLabel,
  cardPoints,
  RANKS,
  rankOf,
  suitOf,
} from '@libs/hearts-shared-ts/hearts-cards';
import {
  decodeHearts,
  type HeartsPosition,
  passDirection,
  positionRules,
  seatAfter,
  seatOfSide,
  sideOfSeat,
} from '@libs/hearts-shared-ts/hearts-position';
import { currentTrick, seatToPlay } from '@libs/hearts-shared-ts/hearts-tricks';
import { plural, t } from '@lingui/core/macro';
import type { GameCompanionTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { heartsSeatName, suitName } from './hearts-copy';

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

function following(
  game: HeartsPosition,
  cards: readonly Card[],
  lead: Card
): GameCompanionTip {
  const suit = suitName(suitOf(lead));
  const points = cards.reduce(
    (sum, card) => sum + cardPoints(card, positionRules(game)),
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
  return cards.length === 3
    ? {
        topic: 'heartsLast',
        mood: 'calm',
        quiet: true,
        message: t`Last to play — shed a high card safely below ${high}.`,
      }
    : {
        topic: 'heartsFollow',
        mood: 'calm',
        quiet: true,
        message: t`Follow ${suit} if you can. ${high} is winning so far.`,
      };
}

export function heartsCompanionTip(
  position: string,
  viewer: GameSide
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
  const cards = currentTrick(game)?.cards ?? [];
  const lead = cards[0];
  return lead === undefined || cards.length === 4
    ? leading(game)
    : following(game, cards, lead);
}
