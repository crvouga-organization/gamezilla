import { plural, t } from '@lingui/core/macro';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import type { GamePlayerName } from '@platform/turn-game-shared/game-frame';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import {
  GAME_SIDES,
  type GameSide,
} from '@platform/turn-game-shared/game-rules';
import { useParticipant } from '@product/game-ui-client/participants';
import {
  type DealAction,
  HeartsDeal,
  type Passing,
} from '@product/hearts-board-client/deal';
import { cardLabel } from '@product/hearts-shared/card-values';
import {
  type Card,
  isCard,
  parseCards,
  writeCards,
} from '@product/hearts-shared/hearts-cards';
import { cardsPerPass } from '@product/hearts-shared/hearts-limits';
import {
  decodeHearts,
  positionRules,
} from '@product/hearts-shared/hearts-position';
import {
  canClaimRemainingTricks,
  legalCards,
} from '@product/hearts-shared/legal-play';
import { passDirection, seatOfSide } from '@product/hearts-shared/seating';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import type { JSX } from '@solidjs/web';
import { createMemo, untrack } from 'solid-js';
import {
  cardName,
  passActionTo,
  passHeading,
  passWaiting,
} from './hearts-copy';
import { guideNotes } from './hearts-guide';
import { heartsPreferences } from './hearts-preferences';
import { useTrickReview } from './hearts-review';
import { type ReviewableHeartsBoard, scorebook } from './hearts-scorebook';
import {
  claimStatus,
  moonPrompt,
  sweepResult,
  useDeferredHeartsAction,
} from './hearts-sweep';
import {
  type HandView,
  handCards,
  heartsWaiting,
  listedPlayerName,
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
  const decoded = decodeHearts(position);
  if (decoded === null) return passDirection(1);
  return positionRules(decoded).passing === 'none'
    ? 'hold'
    : passDirection(decoded.deal);
}

function isPassing(position: string): boolean {
  return decodeHearts(position)?.phase === 'pass';
}

function passSize(text: string) {
  const game = decodeHearts(text);
  return game ? cardsPerPass(positionRules(game)) : 3;
}

function passShown(
  props: GameBoardProps,
  table: ReturnType<typeof useTable>
): Passing | undefined {
  if (
    props.finalPosition !== undefined ||
    table.review.reviewing() ||
    !isPassing(props.position) ||
    props.hand === null
  )
    return undefined;
  const cards =
    props.commitment === null
      ? table.chosen()
      : (parseCards(props.commitment) ?? []);
  return {
    size: passSize(props.position),
    label: passHeading(
      directionOf(props.position),
      props.commitment === null ? 'choosing' : 'sent',
      recipientOf(props, table.nameOf)
    ),
    cards: cards.map((card) => tableCard(card)),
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
  nameOf: GamePlayerName
): string | null {
  if (props.hand === null) return null;
  return passRecipient(props.position, props.orientation, nameOf);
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
  const count = passSize(props.position);
  return {
    label: sending
      ? t`Passing your cards…`
      : passActionTo(directionOf(props.position), pass.recipient),
    status:
      chosen.length === count && !sending
        ? t`${count} of ${count} chosen. Unselect one to swap.`
        : t`${chosen.length} of ${count} chosen`,
    enabled: chosen.length === count,
    pending: sending,
    testId: `${props.testId}-pass`,
    onActivate,
  };
}

function handInstruction(props: GameBoardProps, confirmation?: DealAction) {
  if (props.finalPosition !== undefined) return undefined;
  if (isPassing(props.position))
    return props.commitment === null ? undefined : passWaiting();
  if (!props.interactive || props.hand === null) return undefined;
  if (decodeHearts(props.position)?.phase !== 'play') return undefined;
  if (confirmation?.enabled) return t`Select the card again to cancel.`;
  return confirmation
    ? t`Your turn. Choose a card.`
    : t`Your turn. Play any card.`;
}

function togglePassCard(
  count: number,
  cards: readonly Card[],
  card: Card
): readonly Card[] {
  if (cards.includes(card)) return cards.filter((other) => other !== card);
  return cards.length < count ? [...cards, card] : cards;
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
    label: picked === null ? t`Play card` : t`Play ${cardLabel(picked)}`,
    status:
      picked === null
        ? t`Choose a card to play.`
        : t`${cardName(picked)} chosen.`,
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
  const [selected, setSelected] = createSteadySignal(
    () => [position(), commitment()],
    (): readonly Card[] => []
  );
  const [sending, setSending] = createSteadySignal(
    () => [position(), commitment(), syncKey()],
    () => false
  );
  const commitAction = useDeferredHeartsAction({
    reset: () => [position(), commitment(), syncKey()] as const,
    onSending: () => setSending(true),
    deliver: (action) => props.onAction(action),
  });
  const [picked, setPicked] = createSteadySignal(
    position,
    (): Card | null => null
  );
  const held = createMemo(() => parseCards(props.hand ?? '') ?? []);
  const chosen = createMemo(() =>
    selected().filter((card) => held().includes(card))
  );
  const choose = (card: string): void => {
    if (!props.interactive || sending()) return;
    if (!isPassing(props.position)) {
      if (!confirmPlay()) {
        cues.feel?.('card-play');
        commitAction(card);
      } else if (isCard(card)) setPicked((now) => (now === card ? null : card));
      return;
    }
    if (isCard(card))
      setSelected((now) => togglePassCard(passSize(props.position), now, card));
  };
  const playPicked = (): void => {
    const card = picked();
    if (card !== null && held().includes(card)) {
      cues.feel?.('card-play');
      commitAction(card);
    }
  };
  const send = (): void => {
    setSending(true);
    commitAction(writeCards(chosen()));
  };
  return { chosen, choose, sending, send, picked, playPicked };
}

function pickedCards(card: Card | null): readonly Card[] {
  return card === null ? [] : [card];
}

function useHandCards(
  props: GameBoardProps,
  view: () => HandView,
  selection: () => readonly Card[],
  sending: () => boolean
) {
  const base = createMemo(() => handCards(props, [], view()));
  return createMemo(() => {
    const chosen: readonly string[] =
      props.commitment === null ? selection() : [];
    const locked = sending();
    return base().map((card) => {
      const picked = card.selected === false && chosen.includes(card.id);
      if (!picked && !locked) return card;
      return {
        ...card,
        selected: picked || card.selected,
        enabled: !locked && card.enabled,
      };
    });
  });
}

function useHeartsViews() {
  const highFirst = heartsPreferences.highFirst.use();
  const diamondDeck = heartsPreferences.diamondDeck.use();
  const guide = heartsPreferences.guide.use();
  const forced = heartsPreferences.forced.use();
  const penaltyMarks = heartsPreferences.penaltyMarks.use();
  const dealPoints = heartsPreferences.dealPoints.use();
  const playableFirst = heartsPreferences.playableFirst.use();
  const confirmPlay = heartsPreferences.confirmPlay.use();
  return {
    confirmPlay,
    guide,
    diamondDeck,
    forced,
    table: (): TableView => ({ dealPoints: dealPoints() }),
    hand: (): HandView => ({
      highFirst: highFirst(),
      penaltyMarks: penaltyMarks(),
      playableFirst: playableFirst(),
      confirmPlay: confirmPlay(),
    }),
  };
}

function showAnnouncement(
  props: GameBoardProps,
  table: ReturnType<typeof useTable>
) {
  return (
    !table.review.reviewing() &&
    (table.awaitingHand() ||
      (props.finalPosition === props.position && isPassing(props.position)))
  );
}

function handLabel(review: ReturnType<typeof useTrickReview>, ended: boolean) {
  if (review.practice.active()) return t`Practice choices`;
  if (review.reviewing()) return t`Winning cards by trick`;
  return ended ? t`Your final hand` : t`Your hand`;
}

function useForcedPlay(props: GameBoardProps, enabled: () => boolean) {
  const forced = createMemo(() => {
    if (!enabled() || !props.interactive || props.hand === null) return null;
    const game = decodeHearts(props.position);
    if (game?.phase !== 'play') return null;
    const legal = legalCards(
      game,
      seatOfSide(props.orientation),
      parseCards(props.hand) ?? []
    );
    return legal.length === 1 ? legal[0] : null;
  });
  createSteadyEffect(forced, (card) => {
    if (card) untrack(() => props.onAction(card));
  });
}
function claimControl(board: GameBoardProps): DealAction | undefined {
  if (!board.interactive || !board.hand) return undefined;
  const game = decodeHearts(board.position);
  const hand = parseCards(board.hand);
  const seat = seatOfSide(board.orientation);
  if (!game || !hand || !canClaimRemainingTricks(game, seat, hand))
    return undefined;
  return {
    label: plural(hand.length, {
      one: 'Claim # trick',
      other: 'Claim # tricks',
    }),
    status: claimStatus(game, seat),
    enabled: true,
    testId: board.testId + '-claim',
    onActivate: () => board.onAction('claim'),
  };
}

function useTable(props: ReviewableHeartsBoard) {
  const view = useHeartsViews();
  const pass = usePassSelection(props, view.confirmPlay);
  const players = useSeatPlayers();
  const nameOf = (side: GameSide) =>
    players ? players.nameOf(side) : listedPlayerName(props.seats, side);
  const review = useTrickReview(props, nameOf);
  const seats = createMemo(() =>
    tableSeats(
      {
        position: review.shown(),
        orientation: props.orientation,
        seats: players ? undefined : props.seats,
        committed: props.committed,
        testId: props.testId,
        hand: props.hand,
        ended: !review.reviewing() && props.finalPosition === props.position,
      },
      players?.content,
      view.table()
    )
  );
  const hand = useHandCards(
    props,
    view.hand,
    () =>
      isPassing(props.position) ? pass.chosen() : pickedCards(pass.picked()),
    pass.sending
  );
  const awaitingHand = () => props.interactive && props.hand === null;
  const confirmAction = createMemo(() =>
    view.confirmPlay()
      ? playAction(props, pass.picked(), pass.playPicked)
      : undefined
  );
  const action = () =>
    passControl(
      props,
      {
        chosen: pass.chosen(),
        sending: pass.sending(),
        recipient: recipientOf(props, nameOf),
      },
      pass.send
    );
  return {
    view,
    chosen: pass.chosen,
    choose: pass.choose,
    sending: pass.sending,
    nameOf,
    review,
    seats,
    hand,
    awaitingHand,
    action,
    confirmAction,
  };
}

/**
 * The Hearts table: four seats around the trick, the viewer nearest, and
 * the viewer's own hand. While passing, cards are chosen and passed
 * together; while playing, a card the rules allow is played at once, and
 * one they refuse says why. A watcher sees the table and no hand.
 */
export function HeartsBoard(props: ReviewableHeartsBoard): JSX.Element {
  const table = useTable(props);
  const { review, view, nameOf } = table;
  const book = () =>
    scorebook(props.replayMoves, props.orientation, props.privateChoices, {
      played: props.replay ? props.playedMoves : undefined,
      nameOf,
      jump: review.jump,
    });
  const action = () =>
    review.reviewing()
      ? review.practice.action(props.testId)
      : (table.action() ?? claimControl(props));
  useForcedPlay(
    props,
    () => view.forced() && !view.confirmPlay() && !review.reviewing()
  );
  return (
    <HeartsDeal
      book={book()}
      diamondDeck={view.diamondDeck()}
      guide={tableGuide(table, props.hand)}
      revision={props.position}
      removeLabel={(name) => t`Remove ${name} from pass`}
      confirm={review.reviewing() ? undefined : table.confirmAction()}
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
      showAnnouncement={showAnnouncement(props, table)}
      watching={!props.interactive && props.hand === null}
      playingTricks={review.trickVisible()}
      pass={passShown(props, table)}
      hand={review.reviewing() ? review.winners() : table.hand()}
      handLabel={handLabel(review, props.finalPosition === props.position)}
      handInstruction={
        review.reviewing()
          ? undefined
          : handInstruction(props, table.confirmAction())
      }
      handWaiting={
        review.reviewing() ? undefined : heartsWaiting(props, nameOf)
      }
      onCard={review.reviewing() ? review.inspect : table.choose}
      action={action()}
      sweep={sweepResult(props.position, nameOf, review.reviewing())}
      moonChoice={review.reviewing() ? undefined : moonPrompt(props)}
    />
  );
}

function tableGuide(table: ReturnType<typeof useTable>, hand: string | null) {
  return table.view.guide()
    ? {
        label: t`Table guide`,
        notes: guideNotes(
          table.review.shown(),
          parseCards(hand ?? '') ?? [],
          table.chosen(),
          table.nameOf
        ),
      }
    : undefined;
}
