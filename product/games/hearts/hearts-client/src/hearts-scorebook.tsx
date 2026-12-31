import { t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import type { RecordedMove } from '@platform/turn-game-shared/game-rules';
import { cardPenaltyPoints } from '@product/hearts-shared/card-values';
import { parseCards } from '@product/hearts-shared/hearts-cards';
import {
  decodeHearts,
  type HeartsPosition,
  positionRules,
} from '@product/hearts-shared/hearts-position';
import { trickResponses } from '@product/hearts-shared/hearts-responses';
import {
  moonShot,
  playedBy,
  tricksOf,
  trickWinner,
} from '@product/hearts-shared/hearts-tricks';
import {
  HEARTS_SIDES,
  type Seat,
  seatOfSide,
} from '@product/hearts-shared/seating';
import { cardName, heartsSeatName } from './hearts-copy';
import { passNotes } from './hearts-guide';

function finalCards(before: HeartsPosition, action: string) {
  if (before.phase === 'moon') return before.plays;
  const value = action.replace(/^claim:/, '').split('+')[0] ?? '';
  return [...before.plays, ...(parseCards(value) ?? [])];
}

export function settledDeal(move: RecordedMove): HeartsPosition | null {
  const after = decodeHearts(move.after);
  if (!after?.last || (after.phase !== 'done' && after.plays.length))
    return null;
  const before = decodeHearts(move.before);
  if (!before || (after.deal === before.deal && after.phase !== 'done'))
    return null;
  return {
    ...before,
    phase: 'done',
    plays: finalCards(before, move.action ?? ''),
    scores: after.scores,
    last: after.last,
  };
}

function critique(game: HeartsPosition, seat: Seat) {
  if (game.plays.length !== 52) return '';
  const shot = moonShot(game);
  if (shot)
    return shot.shooter === seat
      ? t`You swept the points.`
      : t`Moon defense failed. Look for an earlier heart you could win.`;
  const rules = positionRules(game);
  const tricks = tricksOf(game);
  const missed = tricks.flatMap((trick, index) =>
    trick.cards.some((card) => cardPenaltyPoints(card, rules) > 0) &&
    trickWinner(trick) !== seat
      ? [index]
      : []
  );
  function responses(index: number, offset: number) {
    const plays = game.plays.slice(0, index * 4 + offset);
    return trickResponses(
      { ...game, phase: 'play', plays },
      seat,
      playedBy(game, seat).slice(index)
    );
  }
  if (missed.length === 1) {
    const only = present(missed[0], 'the sole missed trick');
    const win = responses(only, 3).find((option) => option.ahead);
    if (win) {
      const name = cardName(win.card);
      const number = only + 1;
      return t`Trick ${number} · You missed points on just this trick. ${name} could have won it.`;
    }
  }
  const index = tricks.findIndex((trick) => trick.cards.includes('QS'));
  const trick = tricks[index];
  if (!trick || trickWinner(trick) !== seat) return '';
  const offset = (seat - trick.leader + 4) % 4;
  if (!trick.cards.slice(0, offset).includes('QS')) return '';
  const safe = responses(index, offset).find((option) => !option.ahead);
  if (!safe) return '';
  const name = cardName(safe.card);
  const number = index + 1;
  return t`Trick ${number} · Playing ${name} would have avoided Q♠.`;
}

function passReview(
  moves: NonNullable<GameBoardProps['replayMoves']>,
  side: GameBoardProps['orientation'],
  choices: GameBoardProps['privateChoices']
) {
  const notes = new Map<number, string>();
  for (const choice of choices ?? []) {
    if (choice.side !== side) continue;
    const before = decodeHearts(moves[choice.ply]?.before ?? '');
    const hand = parseCards(choice.hand);
    const cards = parseCards(choice.commitment);
    if (before?.phase !== 'pass' || !hand || !cards) continue;
    const names = cards.map(cardName).join(', ');
    notes.set(
      before.deal,
      [t`You passed ${names}.`, ...passNotes(hand, cards)].join(' ')
    );
  }
  return notes;
}

export function scorebook(
  moves: GameBoardProps['replayMoves'],
  side: GameBoardProps['orientation'],
  choices?: GameBoardProps['privateChoices']
) {
  if (!moves) return undefined;
  const passes = passReview(moves, side, choices);
  const rows = moves.flatMap((move) => {
    const complete = settledDeal(move);
    if (!complete) return [];
    const number = complete.deal;
    return [
      {
        label: t`Deal ${number}`,
        scores: complete.scores,
        note: [passes.get(number), critique(complete, seatOfSide(side))]
          .filter(Boolean)
          .join(' '),
      },
    ];
  });
  if (!rows.length) return undefined;
  return {
    label: t`Score progression`,
    names: HEARTS_SIDES.map(heartsSeatName),
    rows,
  };
}
