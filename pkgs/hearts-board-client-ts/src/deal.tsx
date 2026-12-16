import {
  type CardSuit,
  CardTable,
  type CardTableAction,
  type CardTableCard,
  type CardTableHandCard,
  type CardTablePass,
  type CardTableProps,
  type CardTableSeat,
} from '@pkgs/game-board-ui-client-ts/card-table';
import { createMemo } from 'solid-js';
import { createHeartsInput } from './input';

export type { CardSuit };
export type PlayingCard = CardTableCard;
export type DealAction = CardTableAction;
export type Passing = Pick<CardTablePass, 'label' | 'cards' | 'direction'>;
export type Participant = Omit<CardTableSeat, 'position'> & {
  readonly turnOffset: 0 | 1 | 2 | 3;
};

type HandCard = Omit<CardTableHandCard, 'points'> & {
  readonly result?:
    | {
        readonly kind: 'penalty' | 'trick';
        readonly value: number;
        readonly label: string;
      }
    | undefined;
};

type Deal = Pick<
  CardTableProps,
  | 'testId'
  | 'label'
  | 'handLabel'
  | 'handInstruction'
  | 'handWaiting'
  | 'onCard'
  | 'action'
> & {
  readonly revision: string;
  readonly seats: readonly Participant[];
  readonly hand: readonly HandCard[];
  readonly history: NonNullable<CardTableProps['hearts']>['pile'];
  readonly confirm: DealAction | undefined;
  readonly broken?: NonNullable<CardTableProps['hearts']>['broken'] | undefined;
  readonly onPickup?: (() => void) | undefined;
  readonly scoresLabel: string;
  readonly announcement: string;
  readonly awaitingHand: boolean;
  readonly playingTricks: boolean;
  readonly removeLabel: (name: string) => string;
  readonly pass: Passing | undefined;
};

const clockwise = ['bottom', 'left', 'top', 'right'] as const;

function handRenderer() {
  const rendered = new WeakMap<HandCard, CardTableHandCard>();
  return (card: HandCard): CardTableHandCard => {
    const result = card.result;
    if (!result) return card;
    const previous = rendered.get(card);
    if (previous) return previous;
    const mark = (result.kind === 'penalty' ? '+' : '') + String(result.value);
    const next = { ...card, points: { mark, label: result.label } };
    rendered.set(card, next);
    return next;
  };
}

/** Presents a deal from the viewer's seat, including passing, trick review and play confirmation. */
export function HeartsDeal(props: Deal) {
  const input = createHeartsInput(() => props.onPickup?.());
  const controls = {
    input,
    get remove() {
      return props.removeLabel;
    },
    get confirm() {
      return props.confirm;
    },
    get broken() {
      return props.broken;
    },
    get pile() {
      return props.history;
    },
  };
  const render = handRenderer();
  const hand = createMemo(() => props.hand.map(render));
  const seats = createMemo(() =>
    props.seats.map((seat) => ({
      ...seat,
      position: clockwise[seat.turnOffset],
    }))
  );
  return (
    <CardTable
      hearts={controls}
      label={props.label}
      tableSummary={props.scoresLabel}
      testId={props.testId}
      seats={seats()}
      center={props.announcement}
      centerSpokenOnly={!props.awaitingHand}
      trick={props.playingTricks}
      pass={
        props.pass
          ? {
              label: props.pass.label,
              cards: props.pass.cards,
              size: 3,
              ...(props.pass.direction
                ? { direction: props.pass.direction }
                : {}),
            }
          : undefined
      }
      hand={hand()}
      handLabel={props.handLabel}
      handInstruction={props.handInstruction}
      handWaiting={props.handWaiting}
      cardTestId={(id) => props.testId + '-card-' + id}
      onCard={props.onCard}
      action={props.action}
      dataSet={{ position: props.revision }}
    />
  );
}
