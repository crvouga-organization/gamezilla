import { present } from '@platform/assert-shared/present';
import { cardPoints, dealPoints, JACK_OF_DIAMONDS } from './card-values';
import type { Card } from './hearts-cards';
import { limitReached, playsOnTied } from './hearts-limits';
import {
  type HeartsFormat,
  type HeartsPosition,
  type HeartsRulesConfig,
  positionRules,
} from './hearts-position';
import {
  moonShot,
  penaltyPointsTaken,
  tricksOf,
  trickWinner,
} from './hearts-tricks';
import {
  DEFAULT_HEARTS_RULES,
  JACK_OF_DIAMONDS_BONUS,
} from './hearts-variants';
import type { Seat } from './seating';

export type MoonChoice = 'add' | 'sub';

function jackOfDiamondsWinner(position: HeartsPosition): Seat | null {
  if (!positionRules(position).jackOfDiamonds) return null;
  for (const trick of tricksOf(position))
    if (trick.cards.length === 4 && trick.cards.includes(JACK_OF_DIAMONDS))
      return trickWinner(trick);
  return null;
}

export function trickPoints(
  cards: readonly Card[],
  rulesOrFormat?: HeartsFormat | HeartsRulesConfig
): number {
  return cards.reduce((sum, card) => sum + cardPoints(card, rulesOrFormat), 0);
}

export function takenPoints(position: HeartsPosition): number[] {
  const rules = positionRules(position);
  const taken = [0, 0, 0, 0];
  for (const trick of tricksOf(position))
    if (trick.cards.length === 4) {
      const winner = trickWinner(trick);
      const points = trickPoints(trick.cards, rules);
      taken[winner] = present(taken[winner], 'taken[winner]') + points;
    }
  return taken;
}

export function dealScores(
  taken: readonly number[],
  format?: HeartsFormat
): number[] {
  const total = dealPoints(format);
  const shooter = taken.indexOf(total);
  return shooter < 0
    ? [...taken]
    : taken.map((_, seat) => (seat === shooter ? 0 : total));
}

export function computeDealScores(
  position: HeartsPosition,
  choice?: MoonChoice
): number[] {
  const rules = positionRules(position);
  const shot = moonShot(position);
  const total = dealPoints(rules);
  let scores: number[];
  if (shot === null) {
    scores = penaltyPointsTaken(position);
  } else {
    const swing = shot.kind === 'sun' ? total * 2 : total;
    const mode: MoonChoice = choice ?? (rules.moon === 'sub' ? 'sub' : 'add');
    scores = [0, 1, 2, 3].map((seat) => {
      if (mode === 'sub') return seat === shot.shooter ? -swing : 0;
      return seat === shot.shooter ? 0 : swing;
    });
  }
  const jdWinner = jackOfDiamondsWinner(position);
  if (jdWinner !== null)
    scores[jdWinner] =
      present(scores[jdWinner], 'scores[jdWinner]') + JACK_OF_DIAMONDS_BONUS;
  return scores;
}

export function matchOver(
  scores: readonly number[],
  rulesOrFormat?: HeartsFormat | HeartsRulesConfig
): boolean {
  const rules =
    typeof rulesOrFormat === 'object'
      ? rulesOrFormat
      : { ...DEFAULT_HEARTS_RULES, format: rulesOrFormat ?? 'classic' };
  if (rules.format === 'single') return true;
  return limitReached(scores, rules) && !playsOnTied(scores, rules);
}

export function lowestSeats(scores: readonly number[]): readonly Seat[] {
  const lowest = Math.min(...scores);
  return ([0, 1, 2, 3] as const).filter((seat) => scores[seat] === lowest);
}
