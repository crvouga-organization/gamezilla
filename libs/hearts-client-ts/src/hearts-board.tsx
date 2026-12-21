import {
  type Card,
  parseCards,
  writeCards,
} from '@libs/hearts-shared-ts/hearts-cards';
import {
  decodeHearts,
  passDirection,
  positionRules,
  seatOfSide,
} from '@libs/hearts-shared-ts/hearts-position';
import {
  canClaimRemainingTricks,
  legalCards,
} from '@libs/hearts-shared-ts/hearts-tricks';
import { t } from '@lingui/core/macro';
import { useParticipant } from '@pkgs/game-ui-client-ts/participants';
import {
  type DealAction,
  HeartsDeal,
  type Passing,
} from '@pkgs/hearts-board-client-ts/deal';
import type { GamePlayerName } from '@pkgs/turn-game-shared-ts/game-frame';
import type { GameBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import {
  GAME_SIDES,
  type GameSide,
} from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo } from 'solid-js';
import {
  cardName,
  passActionTo,
  passHeadingTo,
  passWaiting,
} from './hearts-copy';
import { guideNotes } from './hearts-guide';
import { heartsPreferences } from './hearts-preferences';
import { useTrickReview } from './hearts-review';
import { scorebook } from './hearts-scorebook';
import {
  applyOptimisticPlay,
  isPassing,
  moonPrompt,
  passSize,
  pickedCards,
  sweepResult,
  useDeferredHeartsCommit,
  usePassSelection,
} from './hearts-sweep';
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
  const decoded = decodeHearts(position);
  if (decoded === null) return passDirection(1);
  return positionRules(decoded).passing === 'none'
    ? 'hold'
    : passDirection(decoded.deal);
}

function passShown(
  props: GameBoardProps,
  table: ReturnType<typeof useTable>
): Passing | undefined {
  if (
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
    label: passHeadingTo(
      directionOf(props.position),
      props.commitment !== null,
      recipientOf(props, table.players)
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
  const count = passSize(props.position);
  return {
    label: sending
      ? t`Passing your cards…`
      : passActionTo(directionOf(props.position), pass.recipient),
    status:
      chosen.length === count && !sending
        ? t`${count} of ${count} chosen. Unselect a card to choose another.`
        : t`${chosen.length} of ${count} chosen`,
    enabled: chosen.length === count,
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
  if (decodeHearts(props.position)?.phase !== 'play') return undefined;
  return confirming
    ? t`Your turn. Pick a card, then tap its place on the table.`
    : t`Your turn. Play any card.`;
}

function playAction(
  props: GameBoardProps,
  picked: Card | null,
  onPlay: () => void,
  pending: boolean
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
    enabled: picked !== null && !pending,
    testId: `${props.testId}-play`,
    onActivate: onPlay,
  };
}

function useHandCards(args: {
  readonly props: GameBoardProps;
  readonly view: () => HandView;
  readonly selection: () => readonly Card[];
  readonly sending: () => boolean;
  readonly commit: ReturnType<typeof useDeferredHeartsCommit>;
}) {
  const base = createMemo(() => handCards(args.props, [], args.view()));
  return createMemo(() => {
    const chosen: readonly string[] =
      args.props.commitment === null ? args.selection() : [];
    const played = args.commit.optimisticCard();
    const locked = args.sending() || args.commit.pendingAction();
    return base().flatMap((card) => {
      if (played !== null && card.id === played) return [];
      const picked = card.selected === false && chosen.includes(card.id);
      if (!picked && !locked) return [card];
      return [
        {
          ...card,
          selected: picked || card.selected,
          enabled: !locked && card.enabled,
        },
      ];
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

function handLabel(review: ReturnType<typeof useTrickReview>) {
  if (review.practice.active()) return t`Practice choices`;
  return review.reviewing() ? t`Winning cards by trick` : t`Your hand`;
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
  createEffect(forced, (card) => {
    if (card) props.onAction(card);
  });
}
function claimControl(
  board: GameBoardProps,
  commit: (action: string) => void,
  pending: boolean
): DealAction | undefined {
  if (!board.interactive || !board.hand) return undefined;
  const game = decodeHearts(board.position);
  if (
    !game ||
    !canClaimRemainingTricks(
      game,
      seatOfSide(board.orientation),
      parseCards(board.hand) ?? []
    )
  )
    return undefined;
  return {
    label: t`Claim remaining tricks`,
    status: t`You can win every remaining trick and take all remaining points.`,
    enabled: !pending,
    testId: board.testId + '-claim',
    onActivate: () => commit('claim'),
  };
}

function useTableSeats(args: {
  readonly props: GameBoardProps;
  readonly review: ReturnType<typeof useTrickReview>;
  readonly commit: ReturnType<typeof useDeferredHeartsCommit>;
  readonly players: ReturnType<typeof useSeatPlayers>;
  readonly tableView: () => TableView;
}) {
  return createMemo(() => {
    const shown = args.review.shown();
    const position = args.review.reviewing()
      ? shown
      : applyOptimisticPlay(shown, args.commit.optimisticCard());
    return tableSeats(
      {
        position,
        orientation: args.props.orientation,
        committed: args.props.committed,
        testId: args.props.testId,
        hand: args.props.hand,
      },
      args.players?.content,
      args.tableView()
    );
  });
}

function passActionFor(args: {
  readonly props: GameBoardProps;
  readonly pass: ReturnType<typeof usePassSelection>;
  readonly commit: ReturnType<typeof useDeferredHeartsCommit>;
  readonly players: ReturnType<typeof useSeatPlayers>;
}) {
  const send = () => {
    if (args.commit.pendingAction()) return;
    args.pass.setSending(true);
    args.commit.deliver(writeCards(args.pass.chosen()));
  };
  return () =>
    passControl(
      args.props,
      {
        chosen: args.pass.chosen(),
        sending: args.pass.sending(),
        recipient: recipientOf(args.props, args.players),
      },
      send
    );
}

function useTable(props: GameBoardProps) {
  const view = useHeartsViews();
  const commit = useDeferredHeartsCommit(props);
  const pass = usePassSelection(props, view.confirmPlay, commit);
  const players = useSeatPlayers();
  const nameOf = (side: GameSide) => players?.nameOf(side) ?? null;
  const review = useTrickReview(props, nameOf);
  const seats = useTableSeats({
    props,
    review,
    commit,
    players,
    tableView: view.table,
  });
  const hand = useHandCards({
    props,
    view: view.hand,
    selection: () =>
      isPassing(props.position) ? pass.chosen() : pickedCards(pass.picked()),
    sending: pass.sending,
    commit,
  });
  const awaitingHand = () => props.interactive && props.hand === null;
  const confirmAction = () =>
    view.confirmPlay()
      ? playAction(
          props,
          pass.picked(),
          pass.playPicked,
          commit.pendingAction()
        )
      : undefined;
  const action = passActionFor({ props, pass, commit, players });
  return {
    view,
    commit,
    ...pass,
    players,
    nameOf,
    review,
    seats,
    hand,
    awaitingHand,
    action,
    confirmAction,
  };
}

function boardAction(
  props: GameBoardProps,
  table: ReturnType<typeof useTable>
) {
  if (table.review.reviewing())
    return table.review.practice.action(props.testId);
  return (
    table.action() ??
    claimControl(props, table.commit.deliver, table.commit.pendingAction())
  );
}

/**
 * The Hearts table: four seats around the trick, the viewer nearest, and
 * the viewer's own hand. While passing, cards are chosen and passed
 * together; while playing, a card the rules allow is played at once, and
 * one they refuse says why. A watcher sees the table and no hand.
 */
export function HeartsBoard(props: GameBoardProps): JSX.Element {
  const table = useTable(props);
  const { review, view, nameOf } = table;
  useForcedPlay(
    props,
    () =>
      view.forced() &&
      !view.confirmPlay() &&
      !review.reviewing() &&
      !table.commit.pendingAction()
  );
  const reviewing = () => review.reviewing();
  return (
    <HeartsDeal
      book={scorebook(
        props.replayMoves,
        props.orientation,
        props.privateChoices
      )}
      diamondDeck={view.diamondDeck()}
      guide={tableGuide(table, props.hand)}
      revision={props.position}
      removeLabel={(name) => t`Remove ${name} from pass`}
      confirm={reviewing() ? undefined : table.confirmAction()}
      history={review.pile()}
      label={t`Hearts table`}
      scoresLabel={t`Players and scores`}
      testId={props.testId}
      seats={table.seats()}
      announcement={
        reviewing()
          ? t`Reviewing a completed trick`
          : boardCenter(props, table.sending(), table.awaitingHand(), nameOf)
      }
      awaitingHand={!reviewing() && table.awaitingHand()}
      playingTricks={review.trickVisible()}
      pass={passShown(props, table)}
      hand={reviewing() ? review.winners() : table.hand()}
      handLabel={handLabel(review)}
      handInstruction={
        reviewing() ? undefined : handInstruction(props, view.confirmPlay())
      }
      handWaiting={reviewing() ? undefined : heartsWaiting(props, nameOf)}
      onCard={reviewing() ? review.inspect : table.choose}
      action={boardAction(props, table)}
      sweep={sweepResult(props.position, nameOf, reviewing())}
      moonChoice={
        reviewing() ? undefined : moonPrompt(props, table.commit.deliver)
      }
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
