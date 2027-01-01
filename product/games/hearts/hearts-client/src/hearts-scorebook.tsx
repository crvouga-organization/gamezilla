import { plural, t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import {
  createSteadyMemo,
  createSteadySignal,
} from '@platform/clock-client/steady';
import type { GamePlayerName } from '@platform/turn-game-shared/game-frame';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import type { RecordedMove } from '@platform/turn-game-shared/game-rules';
import type { TrickLink } from '@product/hearts-board-client/deal';
import {
  cardLabel,
  cardPenaltyPoints,
} from '@product/hearts-shared/card-values';
import { stepHearts } from '@product/hearts-shared/hearts-actions';
import {
  type Card,
  DECK,
  distinctCards,
  parseCards,
  sortCards,
} from '@product/hearts-shared/hearts-cards';
import {
  decodeHearts,
  encodeHearts,
  type HeartsPosition,
  positionRules,
} from '@product/hearts-shared/hearts-position';
import { trickResponses } from '@product/hearts-shared/hearts-responses';
import {
  type MoonShot,
  moonShot,
  playedBy,
  seatsOfPlays,
  tricksOf,
  trickWinner,
} from '@product/hearts-shared/hearts-tricks';
import { legalCards } from '@product/hearts-shared/legal-play';
import {
  SEATS,
  type Seat,
  seatAfter,
  seatOfSide,
  sideOfSeat,
} from '@product/hearts-shared/seating';
import { createMemo } from 'solid-js';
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

function visibleDeal(
  move: RecordedMove,
  index: number,
  played: readonly RecordedMove[] | undefined
) {
  if (!played) return [];
  const visible = played[index];
  if (
    visible?.before !== move.before ||
    visible.after !== move.after ||
    visible.action !== move.action
  )
    return [];
  const choice = move.action?.startsWith('moon:') ? 1 : 0;
  const start = index + 1 - DECK.length - choice;
  return start < 0 ? [] : played.slice(start, index + 1);
}

function legalPlayCheck(game: HeartsPosition) {
  const seats = seatsOfPlays(game);
  const hands = SEATS.map((seat) => playedBy(game, seat));
  return (before: HeartsPosition, index: number) => {
    const seat = seats[index];
    const card = game.plays[index];
    if (seat === undefined || !card || before.plays.length !== index)
      return false;
    const hand = hands[seat]?.slice(Math.floor(index / 4)) ?? [];
    return legalCards(before, seat, hand).includes(card);
  };
}

function verifiedBefore(move: RecordedMove, expected: string) {
  if (!move.action || move.after !== expected) return null;
  const before = decodeHearts(move.before);
  const step = before && stepHearts(before, move.action);
  return step && encodeHearts(step.position) === expected ? before : null;
}

type ReviewBoard = Pick<GameBoardProps, 'position' | 'playedMoves'>;

function verifiedPreviousDeal(board: ReviewBoard): HeartsPosition | null {
  const moves = board.playedMoves ?? [];
  let expected = board.position;
  for (let i = moves.length - 1; i >= 0; i--) {
    const move = moves[i];
    if (!move || !verifiedBefore(move, expected)) return null;
    const complete = settledDeal(move);
    if (complete) return complete;
    expected = move.before;
  }
  return null;
}

export function useReviewDeal(board: ReviewBoard) {
  const live = createSteadyMemo(() => decodeHearts(board.position));
  const previous = createSteadyMemo(() => {
    const current = live();
    return current?.last && current.plays.length < 4
      ? verifiedPreviousDeal(board)
      : null;
  });
  const deal = () => previous() ?? live();
  const label = () => {
    const number = previous()?.deal;
    return number ? t`Review deal ${number}` : t`Review tricks`;
  };
  const count = () => Math.floor((deal()?.plays.length ?? 0) / 4);
  const [cursor, setCursor] = createSteadySignal(
    () => [live(), previous()],
    () => 0
  );
  const reviewing = createMemo(() => cursor() > 0);
  function line() {
    const number = reviewing() ? deal()?.deal : undefined;
    return number === undefined ? null : t`Reviewing deal ${number}`;
  }
  return { live, deal, label, count, cursor, setCursor, reviewing, line };
}

export type ReviewableHeartsBoard = GameBoardProps & {
  readonly reviewDeal?: ReturnType<typeof useReviewDeal>;
};

function recordedDeal(game: HeartsPosition, moves: readonly RecordedMove[]) {
  if (!moves.length || !distinctCards(game.plays)) return false;
  const legal = legalPlayCheck(game);
  let expected = moves.at(-1)?.after ?? '';
  let index = DECK.length - 1;
  for (const move of moves.toReversed()) {
    const before = verifiedBefore(move, expected);
    if (!before) return false;
    expected = move.before;
    if (before.phase === 'moon') continue;
    if (!legal(before, index)) return false;
    index--;
  }
  return index < 0;
}

function defense(game: HeartsPosition, seat: Seat) {
  const hand = playedBy(game, seat);
  const rules = positionRules(game);
  const penalty = (card: Card) => cardPenaltyPoints(card, rules);
  let earlier = false;
  for (const [index, trick] of tricksOf(game).entries()) {
    const actual = trick.cards[3];
    const last = seatAfter(trick.leader, 3);
    if (earlier && last === seat && actual) {
      const plays = game.plays.slice(0, index * 4 + 3);
      const replies = trickResponses(
        { ...game, phase: 'play', plays },
        seat,
        sortCards(hand.slice(index))
      );
      const table = trick.cards
        .slice(0, 3)
        .reduce((sum, card) => sum + penalty(card), 0);
      const win = replies.find(
        (reply) => reply.ahead && table + penalty(reply.card) > 0
      );
      if (win)
        return {
          index,
          actual,
          card: win.card,
          points: table + penalty(win.card),
        };
    }
    if (trick.cards.some(penalty)) earlier = true;
  }
  return null;
}

type DealReview = {
  readonly verified: boolean;
  readonly name: (seat: Seat) => string;
};

function moonDefense(
  game: HeartsPosition,
  seat: Seat,
  shot: MoonShot,
  { verified, name }: DealReview
) {
  const shooter = name(shot.shooter);
  const option = verified ? defense(game, seat) : null;
  if (!option)
    return shot.kind === 'sun'
      ? t`${shooter} shot the sun.`
      : t`${shooter} shot the moon.`;
  const player = name(seat);
  const number = option.index + 1;
  const played = cardLabel(option.actual);
  const card = cardLabel(option.card);
  const points = plural(option.points, {
    one: '# penalty point',
    other: '# penalty points',
  });
  const note =
    shot.kind === 'sun'
      ? t`Trick ${number} · ${player} played ${played} last. ${card} would take ${points} and stop ${shooter}’s sun.`
      : t`Trick ${number} · ${player} played ${played} last. ${card} would take ${points} and stop ${shooter}’s moon.`;
  return { note, number };
}

function critique(game: HeartsPosition, seat: Seat, review: DealReview) {
  if (game.plays.length !== 52) return '';
  const shot = moonShot(game);
  if (shot)
    return shot.shooter === seat
      ? t`You swept the points.`
      : moonDefense(game, seat, shot, review);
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
      return {
        number,
        note: t`Trick ${number} · You missed points on just this trick. ${name} could have won it.`,
      };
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
  return {
    number,
    note: t`Trick ${number} · Playing ${name} would have avoided Q♠.`,
  };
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
  choices?: GameBoardProps['privateChoices'],
  view?:
    | GameBoardProps['playedMoves']
    | {
        readonly played: GameBoardProps['playedMoves'];
        readonly nameOf: GamePlayerName;
        readonly jump: (
          game: HeartsPosition,
          trick: number
        ) => TrickLink | undefined;
      }
) {
  if (!moves) return undefined;
  const review =
    view && 'played' in view
      ? view
      : { played: view, nameOf: undefined, jump: undefined };
  const seatName = (seat: Seat) => {
    const side = sideOfSeat(seat);
    const name = review.nameOf?.(side)?.trim();
    return name === undefined || name === '' ? heartsSeatName(side) : name;
  };
  const passes = passReview(moves, side, choices);
  const rows = moves.flatMap((move, index) => {
    const complete = settledDeal(move);
    if (!complete) return [];
    const number = complete.deal;
    const verified =
      complete.plays.length === DECK.length &&
      recordedDeal(complete, visibleDeal(move, index, review.played));
    const advice = critique(complete, seatOfSide(side), {
      verified,
      name: seatName,
    });
    const tip =
      typeof advice === 'string' ? { note: advice, number: null } : advice;
    return [
      {
        label: t`Deal ${number}`,
        scores: complete.scores,
        link:
          verified && tip.number !== null
            ? review.jump?.(complete, tip.number)
            : undefined,
        note: [passes.get(number), tip.note].filter(Boolean).join(' '),
      },
    ];
  });
  if (!rows.length) return undefined;
  return {
    label: t`Score progression`,
    closeLabel: t`Back to table`,
    totalsLabel: t`Totals`,
    names: SEATS.map(seatName),
    rows,
  };
}
