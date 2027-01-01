import { plural, t } from '@lingui/core/macro';
import {
  createSteadyMemo,
  createSteadySignal,
} from '@platform/clock-client/steady';
import type { GamePlayerName } from '@platform/turn-game-shared/game-frame';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { cardLabel, cardPoints } from '@product/hearts-shared/card-values';
import { stepHearts } from '@product/hearts-shared/hearts-actions';
import { type Card, suitOf } from '@product/hearts-shared/hearts-cards';
import {
  decodeHearts,
  encodeHearts,
  type HeartsPosition,
  type HeartsRulesConfig,
  positionRules,
} from '@product/hearts-shared/hearts-position';
import {
  currentTrick,
  tricksOf,
  trickWinner,
} from '@product/hearts-shared/hearts-tricks';
import { trickPoints } from '@product/hearts-shared/scoring';
import { seatAfter, sideOfSeat } from '@product/hearts-shared/seating';
import { createMemo } from 'solid-js';
import { cardName, heartsSeatName, suitName } from './hearts-copy';
import { useEndingPractice } from './hearts-ending';
import { settledDeal } from './hearts-scorebook';
import { tableCard } from './hearts-table-view';

type ReviewBoard = Pick<GameBoardProps, 'position' | 'playedMoves'>;

function verifiedPreviousDeal(board: ReviewBoard): HeartsPosition | null {
  const moves = board.playedMoves ?? [];
  let expected = board.position;
  for (let i = moves.length - 1; i >= 0; i--) {
    const move = moves[i];
    if (!move?.action || move.after !== expected) return null;
    const before = decodeHearts(move.before);
    const step = before && stepHearts(before, move.action);
    if (!step || encodeHearts(step.position) !== expected) return null;
    const complete = settledDeal(move);
    if (complete) return complete;
    expected = move.before;
  }
  return null;
}

function useReviewDeal(board: ReviewBoard) {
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
  return { live, deal, label, count, cursor, setCursor, reviewing };
}

function scorebookJump(review: ReturnType<typeof useReviewDeal>) {
  return (source: HeartsPosition, number: number) => {
    function available() {
      const shown = review.deal();
      return (
        shown !== null &&
        !review.reviewing() &&
        number >= 1 &&
        number <= review.count() &&
        encodeHearts(shown) === encodeHearts(source)
      );
    }
    if (!available()) return undefined;
    return {
      label: t`Review trick ${number}`,
      open: () => {
        if (!available()) return false;
        review.setCursor(number * 4);
        return true;
      },
    };
  };
}

function reviewPosition(
  source: HeartsPosition | null,
  cursor: number
): HeartsPosition | null {
  if (!source || cursor === source.plays.length) return source;
  const scores =
    source.phase === 'done'
      ? source.scores.map((score, i) => score - (source.last?.[i] ?? 0))
      : source.scores;
  return {
    ...source,
    phase: 'play',
    plays: source.plays.slice(0, cursor),
    scores,
  };
}

export function useTrickReview(board: ReviewBoard, nameOf: GamePlayerName) {
  const review = useReviewDeal(board);
  return { ...useTrickView(review, nameOf), jump: scorebookJump(review) };
}

function useTrickView(
  review: ReturnType<typeof useReviewDeal>,
  nameOf: GamePlayerName
) {
  const { live, deal, label, count, cursor, setCursor, reviewing } = review;
  const practice = useEndingPractice(
    () => (reviewing() ? deal() : null),
    nameOf
  );
  const trickVisible = () =>
    reviewing() || live()?.phase === 'play' || !!live()?.plays.length;
  const index = () => Math.ceil(cursor() / 4);
  const shown = createMemo(
    () =>
      practice.shown() ??
      (reviewing() ? reviewPosition(deal(), cursor()) : live())
  );
  const winners = createMemo(
    () =>
      practice.cards() ??
      (reviewing() ? winningCards(deal(), index(), stepLabel()) : [])
  );
  function stepLabel() {
    if (practice.active()) return practice.stepLabel();
    return cursor() % 4 === 0 ? t`Replay trick` : t`Next card`;
  }
  function step() {
    setCursor(cursor() % 4 === 0 ? cursor() - 3 : cursor() + 1);
  }
  function inspect(id: string) {
    if (practice.active()) practice.select(id);
    else {
      const number = winners().findIndex((card) => card.id === id) + 1;
      if (number === index()) step();
      else if (number) setCursor(number * 4);
    }
  }
  const pile = () =>
    count()
      ? {
          count: count(),
          open: reviewing(),
          label: reviewing() ? t`Back to table` : label(),
          toggle: () => setCursor(reviewing() ? 0 : count() * 4),
          step: practice.active() ? practice.step : step,
          stepLabel: stepLabel(),
          summary: practice.active()
            ? practice.caption()
            : reviewing()
              ? t`Trick ${index()} of ${count()} · ${summary(shown(), nameOf)}`
              : '',
          hint:
            reviewing() && !practice.active()
              ? t`Tap the winning card again to replay, then tap to reveal each card.`
              : '',
        }
      : undefined;
  return { reviewing, shown, winners, inspect, pile, trickVisible, practice };
}

function pointsSummary(cards: readonly Card[], rules: HeartsRulesConfig) {
  const total = trickPoints(cards, rules);
  const points = plural(total, { one: '# point', other: '# points' });
  if (!total) return points;
  const penalties = cards.flatMap((card) => {
    const value = cardPoints(card, rules);
    return value ? [`${cardLabel(card)} ${value > 0 ? '+' : ''}${value}`] : [];
  });
  return t`${points} (${penalties.join(', ')})`;
}

function summary(deal: HeartsPosition | null, nameOf: GamePlayerName) {
  const trick = deal && currentTrick(deal);
  const card = trick?.cards.at(-1);
  const lead = trick?.cards[0];
  if (!deal || !trick || !card || !lead) return '';
  const who = (side: ReturnType<typeof sideOfSeat>) =>
    nameOf(side) ?? heartsSeatName(side);
  const player = who(
    sideOfSeat(seatAfter(trick.leader, trick.cards.length - 1))
  );
  const seat = trickWinner(trick);
  const winner = who(sideOfSeat(seat));
  const winning = trick.cards[(seat - trick.leader + 4) % 4];
  if (!winning) return '';
  const high = cardLabel(winning);
  const suit = suitName(suitOf(lead));
  const played = cardName(card);
  const points = pointsSummary(trick.cards, positionRules(deal));
  return trick.cards.length === 4
    ? t`${player} played ${played}. ${winner} won with ${high}. Only ${suit} can win. ${points}.`
    : t`${player} played ${played}. ${winner} is ahead with ${high}. ${points} so far.`;
}

function winningCards(
  live: HeartsPosition | null,
  index: number,
  stepLabel: string
) {
  if (!live) return [];
  const count = Math.floor(live.plays.length / 4);
  return tricksOf(live)
    .slice(0, count)
    .flatMap((trick, i) => {
      const card = trick.cards[(trickWinner(trick) - trick.leader + 4) % 4];
      if (!card) return [];
      const number = i + 1;
      const label = t`Trick ${number} of ${count}`;
      return [
        {
          ...tableCard(card),
          enabled: true,
          selected: number === index,
          result: {
            kind: 'trick' as const,
            value: number,
            label: number === index ? label + ', ' + stepLabel : label,
          },
        },
      ];
    });
}
