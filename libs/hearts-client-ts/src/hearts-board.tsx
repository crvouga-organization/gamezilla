import {
  type Card,
  isCard,
  parseCards,
  suitOf,
  writeCards,
} from '@libs/hearts-shared-ts/hearts-cards';
import {
  decodeHearts,
  type HeartsPosition,
  passDirection,
} from '@libs/hearts-shared-ts/hearts-position';
import { heartsBroken } from '@libs/hearts-shared-ts/hearts-tricks';
import { t } from '@lingui/core/macro';
import { useOptionalTimers } from '@pkgs/clock-client-ts/solid';
import { useParticipant } from '@pkgs/game-ui-client-ts/participants';
import {
  type DealAction,
  HeartsDeal,
  type Passing,
} from '@pkgs/hearts-board-client-ts/deal';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GamePlayerName } from '@pkgs/turn-game-shared-ts/game-frame';
import type { GameBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import {
  GAME_SIDES,
  type GameSide,
} from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal } from 'solid-js';
import {
  cardName,
  passActionTo,
  passHeadingTo,
  passWaiting,
} from './hearts-copy';
import { heartsPreferences } from './hearts-preferences';
import { useTrickReview } from './hearts-review';
import {
  type HandView,
  handCards,
  heartsWaiting,
  passRecipient,
  type TableView,
  tableCard,
  tableCenter,
  tableSeats,
} from './hearts-table-view';

function useSeatPlayers():
  | { content: (side: GameSide) => JSX.Element; nameOf: GamePlayerName }
  | undefined {
  const lend = useParticipant();
  if (lend === undefined) return undefined;
  const players = new Map(
    GAME_SIDES.map((side) => [side, lend(side)] as const)
  );
  return {
    content: (side) => players.get(side)?.content,
    nameOf: (side) => players.get(side)?.name ?? null,
  };
}

function directionOf(position: string) {
  return passDirection(decodeHearts(position)?.deal ?? 1);
}

function isPassing(position: string): boolean {
  return decodeHearts(position)?.phase === 'pass';
}

function passShown(
  props: GameBoardProps,
  chosen: readonly Card[],
  recipient: string | null
): Passing | undefined {
  if (props.hand === null) return undefined;
  const cards =
    props.commitment === null ? chosen : (parseCards(props.commitment) ?? []);
  const direction = directionOf(props.position);
  return {
    label: passHeadingTo(direction, props.commitment !== null, recipient),
    cards: cards.map((card) => tableCard(card)),
    direction,
  };
}

function passControl(
  props: GameBoardProps,
  pass: PassState,
  onSend: () => void
): DealAction | undefined {
  const open = props.interactive || pass.sending;
  if (
    !isPassing(props.position) ||
    props.hand === null ||
    props.commitment !== null ||
    !open
  )
    return undefined;
  return passButton(props, pass, onSend);
}

function boardCenter(
  props: GameBoardProps,
  sending: boolean,
  awaitingHand: boolean,
  nameOf: GamePlayerName
): string {
  if (sending) return t`Passing your cards…`;
  if (awaitingHand) return t`Your cards are on their way.`;
  return tableCenter(
    props,
    props.hand === null || !props.interactive ? null : props.orientation,
    nameOf,
    true
  );
}

function recipientOf(
  props: GameBoardProps,
  players: ReturnType<typeof useSeatPlayers>
): string | null {
  if (props.hand === null) return null;
  return passRecipient(
    props.position,
    props.orientation,
    (side) => players?.nameOf(side) ?? null
  );
}

type PassState = {
  readonly chosen: readonly Card[];
  readonly sending: boolean;
  readonly recipient: string | null;
};

function passButton(
  props: GameBoardProps,
  pass: PassState,
  onActivate: () => void
): DealAction {
  const { chosen, sending } = pass;
  return {
    label: sending
      ? t`Passing your cards…`
      : passActionTo(directionOf(props.position), pass.recipient),
    status:
      chosen.length === 3 && !sending
        ? t`3 of 3 chosen. Unselect a card to choose another.`
        : t`${chosen.length} of 3 chosen`,
    enabled: chosen.length === 3,
    pending: sending,
    testId: `${props.testId}-pass`,
    onActivate,
  };
}

function handInstruction(
  props: GameBoardProps,
  confirming: boolean
): string | undefined {
  if (isPassing(props.position))
    return props.commitment === null ? undefined : passWaiting();
  if (!props.interactive || props.hand === null) return undefined;
  return confirming
    ? t`Your turn. Pick a card, then tap its place on the table.`
    : t`Your turn. Play any card.`;
}

function togglePassCard(cards: readonly Card[], card: Card): readonly Card[] {
  if (cards.includes(card)) return cards.filter((other) => other !== card);
  return cards.length < 3 ? [...cards, card] : cards;
}

function playAction(
  props: GameBoardProps,
  picked: Card | null,
  onPlay: () => void
): DealAction | undefined {
  if (
    decodeHearts(props.position)?.phase !== 'play' ||
    props.hand === null ||
    !props.interactive
  )
    return undefined;
  return {
    label: t`Play card`,
    status:
      picked === null
        ? t`Choose a card to play.`
        : t`${cardName(picked)} chosen. Tap its place on the table to play it.`,
    enabled: picked !== null,
    testId: `${props.testId}-play`,
    onActivate: onPlay,
  };
}

function usePassSelection(props: GameBoardProps, confirmPlay: () => boolean) {
  const cues = useGameCuePort();
  const position = createMemo(() => props.position);
  const commitment = createMemo(() => props.commitment);
  const syncKey = createMemo(() => props.syncKey);
  const [selected, setSelected] = createSignal<readonly Card[]>(() => {
    position();
    commitment();
    return [];
  });
  const [sending, setSending] = createSignal(() => {
    position();
    commitment();
    syncKey();
    return false;
  });
  const [picked, setPicked] = createSignal<Card | null>(() => {
    position();
    return null;
  });
  const held = createMemo(() => parseCards(props.hand ?? '') ?? []);
  const chosen = createMemo(() =>
    selected().filter((card) => held().includes(card))
  );
  const choose = (card: string): void => {
    if (!props.interactive || sending()) return;
    if (!isPassing(props.position)) {
      if (!confirmPlay()) {
        cues.feel?.('card-play');
        props.onAction(card);
      } else if (isCard(card)) setPicked((now) => (now === card ? null : card));
      return;
    }
    if (isCard(card)) setSelected((now) => togglePassCard(now, card));
  };
  const playPicked = (): void => {
    const card = picked();
    if (card !== null && held().includes(card)) {
      cues.feel?.('card-play');
      props.onAction(card);
    }
  };
  return { chosen, choose, sending, setSending, picked, playPicked };
}

function pickedCards(card: Card | null): readonly Card[] {
  return card === null ? [] : [card];
}

type PassSnapshot = { readonly deal: number; readonly cards: readonly Card[] };

function nextPassHighlight(
  pos: HeartsPosition | null,
  held: readonly Card[],
  lastPass: PassSnapshot | null
): {
  readonly nextPass: PassSnapshot | null;
  readonly incoming: readonly Card[] | null;
} {
  if (!pos) return { nextPass: lastPass, incoming: null };
  if (pos.phase === 'pass' && held.length > 0) {
    return { nextPass: { deal: pos.deal, cards: held }, incoming: [] };
  }
  if (
    pos.phase === 'play' &&
    pos.plays.length === 0 &&
    lastPass?.deal === pos.deal
  ) {
    return {
      nextPass: null,
      incoming: held.filter((c) => !lastPass.cards.includes(c)),
    };
  }
  if (pos.phase !== 'play' || pos.plays.length >= 4) {
    return { nextPass: null, incoming: [] };
  }
  return { nextPass: lastPass, incoming: null };
}

function useRecentPassCards(props: GameBoardProps) {
  const timers = useOptionalTimers();
  const [recent, setRecent] = createSignal<readonly Card[]>([]);
  let lastPass: PassSnapshot | null = null;
  createEffect(
    () => ({
      pos: decodeHearts(props.position),
      held: parseCards(props.hand ?? '') ?? [],
    }),
    ({ pos, held }) => {
      const next = nextPassHighlight(pos, held, lastPass);
      lastPass = next.nextPass;
      if (next.incoming === null) return;
      setRecent(next.incoming);
      if (next.incoming.length === 0 || !timers) return;
      const timer = timers.setTimeout(() => setRecent([]), 2500);
      return () => timers.clearTimeout(timer);
    }
  );
  return recent;
}

type HandCardState = {
  readonly view: () => HandView;
  readonly selection: () => readonly Card[];
  readonly sending: () => boolean;
  readonly recent: () => readonly Card[];
};

function useHandCards(props: GameBoardProps, state: HandCardState) {
  const base = createMemo(() => handCards(props, [], state.view()));
  return createMemo(() => {
    const chosen: readonly string[] =
      props.commitment === null ? state.selection() : [];
    const locked = state.sending();
    const suggested = new Set<string>(parseCards(props.suggested ?? '') ?? []);
    const incoming = new Set<string>(state.recent());
    return base().map((card) => {
      const picked = card.selected === false && chosen.includes(card.id);
      const isSuggested = suggested.has(card.id);
      const isRecent = incoming.has(card.id);
      if (!picked && !locked && !isSuggested && !isRecent) return card;
      return {
        ...card,
        selected: picked || card.selected,
        enabled: !locked && card.enabled,
        suggested: isSuggested,
        recent: isRecent,
      };
    });
  });
}

function useHeartsViews() {
  const penaltyMarks = heartsPreferences.penaltyMarks.use();
  const dealPoints = heartsPreferences.dealPoints.use();
  const playableFirst = heartsPreferences.playableFirst.use();
  const confirmPlay = heartsPreferences.confirmPlay.use();
  return {
    confirmPlay,
    table: (): TableView => ({ dealPoints: dealPoints() }),
    hand: (): HandView => ({
      penaltyMarks: penaltyMarks(),
      playableFirst: playableFirst(),
      confirmPlay: confirmPlay(),
    }),
  };
}

function useBrokenStatus(props: GameBoardProps) {
  return createMemo(() => {
    const pos = decodeHearts(props.position);
    if (!pos) return undefined;
    const active = heartsBroken(pos);
    const firstH = pos.plays.findIndex((c) => suitOf(c) === 'H');
    return {
      active,
      pulse: active && firstH === pos.plays.length - 1,
      label: t`Hearts broken`,
    };
  });
}

function useTableSeats(
  props: GameBoardProps,
  shown: () => string,
  players: ReturnType<typeof useSeatPlayers>,
  view: () => TableView
) {
  return createMemo(() =>
    tableSeats(
      {
        position: shown(),
        orientation: props.orientation,
        committed: props.committed,
        testId: props.testId,
        hand: props.hand,
      },
      players?.content,
      view()
    )
  );
}

function useTable(props: GameBoardProps) {
  const cues = useGameCuePort();
  const view = useHeartsViews();
  const { chosen, choose, sending, setSending, picked, playPicked } =
    usePassSelection(props, view.confirmPlay);
  const recent = useRecentPassCards(props);
  const players = useSeatPlayers();
  const nameOf = (side: GameSide) => players?.nameOf(side) ?? null;
  const review = useTrickReview(() => props.position, nameOf);
  const broken = useBrokenStatus(props);
  const seats = useTableSeats(props, review.shown, players, view.table);
  const hand = useHandCards(props, {
    view: view.hand,
    selection: () =>
      isPassing(props.position) ? chosen() : pickedCards(picked()),
    sending,
    recent,
  });
  const awaitingHand = () => props.interactive && props.hand === null;
  const confirmAction = () =>
    view.confirmPlay() ? playAction(props, picked(), playPicked) : undefined;
  const send = () => {
    setSending(true);
    props.onAction(writeCards(chosen()));
  };
  const action = () =>
    passControl(
      props,
      {
        chosen: chosen(),
        sending: sending(),
        recipient: recipientOf(props, players),
      },
      send
    );
  return {
    view,
    chosen,
    choose,
    sending,
    players,
    nameOf,
    review,
    broken,
    onPickup: () => cues.feel?.('select'),
    seats,
    hand,
    awaitingHand,
    action,
    confirmAction,
  };
}

/**
 * The Hearts table: four seats around the trick, the viewer nearest, and
 * the viewer's own hand. While passing, three cards are chosen and passed
 * together; while playing, a card the rules allow is played at once, and
 * one they refuse says why. A watcher sees the table and no hand.
 */
export function HeartsBoard(props: GameBoardProps): JSX.Element {
  const table = useTable(props);
  const { review, view, nameOf, players } = table;
  return (
    <HeartsDeal
      revision={props.position}
      removeLabel={(name) => t`Remove ${name} from pass`}
      confirm={review.reviewing() ? undefined : table.confirmAction()}
      broken={review.reviewing() ? undefined : table.broken()}
      onPickup={table.onPickup}
      history={review.pile()}
      label={t`Hearts table`}
      scoresLabel={t`Players and scores`}
      testId={props.testId}
      seats={table.seats()}
      announcement={
        review.reviewing()
          ? t`Reviewing a completed trick`
          : boardCenter(props, table.sending(), table.awaitingHand(), nameOf)
      }
      awaitingHand={table.awaitingHand()}
      playingTricks={review.trickVisible()}
      pass={
        isPassing(props.position)
          ? passShown(props, table.chosen(), recipientOf(props, players))
          : undefined
      }
      hand={review.reviewing() ? review.winners() : table.hand()}
      handLabel={review.reviewing() ? t`Winning cards by trick` : t`Your hand`}
      handInstruction={
        review.reviewing()
          ? undefined
          : handInstruction(props, view.confirmPlay())
      }
      handWaiting={
        review.reviewing() ? undefined : heartsWaiting(props, nameOf)
      }
      onCard={review.reviewing() ? review.inspect : table.choose}
      action={table.action()}
    />
  );
}
