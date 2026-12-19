import {
  parseHeartsAction,
  replayHearts,
} from '@libs/hearts-shared-ts/hearts-actions';
import {
  type Card,
  cardLabel,
  cardPoints,
  suitOf,
} from '@libs/hearts-shared-ts/hearts-cards';
import {
  decodeHearts,
  encodeHearts,
  type HeartsFormat,
  type HeartsPosition,
  seatAfter,
  sideOfSeat,
} from '@libs/hearts-shared-ts/hearts-position';
import {
  currentTrick,
  trickPoints,
  tricksOf,
  trickWinner,
} from '@libs/hearts-shared-ts/hearts-tricks';
import { plural, t } from '@lingui/core/macro';
import type { GamePlayerName } from '@pkgs/turn-game-shared-ts/game-frame';
import type { GameBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { createMemo, createSignal } from 'solid-js';
import { cardName, heartsSeatName, suitName } from './hearts-copy';
import { useEndingPractice } from './hearts-ending';
import { tableCard } from './hearts-table-view';

function verifiedPreviousDeal(
  board: Pick<GameBoardProps, 'position' | 'publicActions'>,
  live: HeartsPosition | null
): HeartsPosition | null {
  if (!live?.last || live.plays.length >= 4) return null;
  const actions = board.publicActions?.();
  if (!actions?.length) return null;
  const steps = replayHearts(actions);
  const end = steps.at(-1);
  if (
    !end ||
    steps.length !== actions.length ||
    encodeHearts(end.position) !== board.position
  )
    return null;
  const index = steps.findLastIndex(
    (step) => step.position.plays.length === 51
  );
  const before = steps[index]?.position;
  const action = parseHeartsAction(actions[index + 1] ?? '');
  if (!before || action?.kind !== 'card') return null;
  return {
    ...before,
    phase: 'done',
    plays: [...before.plays, action.card],
    scores: live.scores,
    last: live.last,
  };
}

function useReviewDeal(
  board: Pick<GameBoardProps, 'position' | 'publicActions'>
) {
  const live = createMemo(() => decodeHearts(board.position));
  const previous = createMemo(() => verifiedPreviousDeal(board, live()));
  const deal = () => previous() ?? live();
  const label = () => {
    const number = previous()?.deal;
    return number ? t`Review deal ${number}` : t`Review tricks`;
  };
  const count = () => Math.floor((deal()?.plays.length ?? 0) / 4);
  const [cursor, setCursor] = createSignal(() => {
    deal();
    return 0;
  });
  const reviewing = createMemo(() => cursor() > 0);
  return { live, deal, label, count, cursor, setCursor, reviewing };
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

export function useTrickReview(
  board: Pick<GameBoardProps, 'position' | 'publicActions'>,
  nameOf: GamePlayerName
) {
  const { live, deal, label, count, cursor, setCursor, reviewing } =
    useReviewDeal(board);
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

function pointsSummary(cards: readonly Card[], format?: HeartsFormat) {
  const total = trickPoints(cards, format);
  const points = plural(total, { one: '# point', other: '# points' });
  if (!total) return points;
  const penalties = cards.flatMap((card) => {
    const value = cardPoints(card, format);
    return value ? [`${cardLabel(card)} +${value}`] : [];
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
  const points = pointsSummary(trick.cards, deal.format);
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
