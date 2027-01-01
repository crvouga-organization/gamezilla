import { plural, t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import type { GamePlayerName } from '@platform/turn-game-shared/game-frame';
import {
  type Card,
  rankOf,
  SUITS,
  suitOf,
} from '@product/hearts-shared/hearts-cards';
import {
  type HeartsPosition,
  positionRules,
} from '@product/hearts-shared/hearts-position';
import {
  currentTrick,
  penaltyPointsTaken,
  tricksOf,
  trickWinner,
} from '@product/hearts-shared/hearts-tricks';
import { heartsBroken } from '@product/hearts-shared/legal-play';
import { trickPoints } from '@product/hearts-shared/scoring';
import { seatAfter, sideOfSeat } from '@product/hearts-shared/seating';
import { cardName, heartsSeatName, suitName } from './hearts-copy';

export function passNotes(held: readonly Card[], chosen: readonly Card[]) {
  const keep = held.filter((c) => !chosen.includes(c));
  const notes: string[] = [];
  for (const suit of SUITS) {
    if (
      chosen.some((c) => suitOf(c) === suit) &&
      !keep.some((c) => suitOf(c) === suit)
    ) {
      const name = suitName(suit);
      notes.push(t`Passing clears ${name} before the incoming cards.`);
    }
  }
  if (
    keep.some((c) => suitOf(c) === 'S' && rankOf(c) >= 10) &&
    keep.filter((c) => suitOf(c) === 'S' && rankOf(c) < 10).length < 3
  )
    notes.push(t`High spades have little cover. Consider passing one.`);
  if (keep.some((c) => suitOf(c) === 'H' && rankOf(c) >= 10))
    notes.push(t`A high heart can stop a moon shot but may win points.`);
  return notes.length
    ? notes
    : [t`Try clearing a short suit so you can discard points.`];
}
function voidNotes(game: HeartsPosition, nameOf: GamePlayerName) {
  const notes = new Set<string>();
  for (const trick of tricksOf(game)) {
    const first = trick.cards[0];
    if (!first) continue;
    const led = suitOf(first);
    for (const [index, card] of trick.cards.entries()) {
      if (suitOf(card) === led) continue;
      const side = sideOfSeat(seatAfter(trick.leader, index));
      const name = nameOf(side) ?? heartsSeatName(side);
      const suit = suitName(led);
      notes.add(t`${name} is out of ${suit}.`);
    }
  }
  return [...notes];
}

export function activeTrick(game: HeartsPosition) {
  const trick = currentTrick(game);
  if (!trick || trick.cards.length === 4) return null;
  const winner = trickWinner(trick);
  const offset = (winner - trick.leader + 4) % 4;
  const high = present(trick.cards[offset], 'winning card in an open trick');
  const rules = positionRules(game);
  return {
    winner: sideOfSeat(winner),
    high,
    suit: suitOf(high),
    points: trickPoints(trick.cards, rules),
    last: trick.cards.length === 3,
    rules,
  };
}

export type ActiveTrick = NonNullable<ReturnType<typeof activeTrick>>;

function trickNote(game: HeartsPosition, nameOf: GamePlayerName) {
  const trick = activeTrick(game);
  if (!trick) return [];
  const card = cardName(trick.high);
  const player = nameOf(trick.winner) ?? heartsSeatName(trick.winner);
  const points = plural(trick.points, { one: '# point', other: '# points' });
  return [t`${card} is winning for ${player}. ${points} so far.`];
}

export function guideNotes(
  game: HeartsPosition | null,
  held: readonly Card[],
  chosen: readonly Card[],
  nameOf: GamePlayerName
) {
  if (!game || game.phase === 'moon') return [];
  if (game.phase === 'pass') return held.length ? passNotes(held, chosen) : [];
  const left = 13 - game.plays.filter((c) => suitOf(c) === 'H').length;
  const queen = game.plays.includes('QS') ? t`Q♠ played` : t`Q♠ still out`;
  const broken = heartsBroken(game) ? t`Hearts broken` : t`Hearts unbroken`;
  const notes = [
    ...trickNote(game, nameOf),
    t`${broken} · ${left} remaining · ${queen}`,
  ];
  const taken = penaltyPointsTaken(game).filter((n) => n > 0);
  if (taken.length === 1 && game.plays.length < 52)
    notes.push(
      t`One player has all the points. Taking one heart can stop a moon shot.`
    );
  return [...notes, ...voidNotes(game, nameOf)];
}
