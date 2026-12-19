import {
  type Card,
  dealPoints,
  isCard,
  parseCards,
  writeCards,
} from '@libs/hearts-shared-ts/hearts-cards';
import { cardsPerPass } from '@libs/hearts-shared-ts/hearts-limits';
import {
  decodeHearts,
  passDirection,
  positionRules,
  seatOfSide,
} from '@libs/hearts-shared-ts/hearts-position';
import {
  canClaimRemainingTricks,
  legalCards,
  moonShot,
} from '@libs/hearts-shared-ts/hearts-tricks';
import { t } from '@lingui/core/macro';
import { useParticipant } from '@pkgs/game-ui-client-ts/participants';
import {
  type DealAction,
  HeartsDeal,
  type MoonChoicePrompt,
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
import { guideNotes } from './hearts-guide';
import { heartsPreferences } from './hearts-preferences';
import { useTrickReview } from './hearts-review';
import { scorebook } from './hearts-scorebook';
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

function isPassing(position: string): boolean {
  return decodeHearts(position)?.phase === 'pass';
}

function passSize(text: string) {
  const game = decodeHearts(text);
  return game ? cardsPerPass(positionRules(game)) : 3;
}

function passShown(
  props: GameBoardProps,
  chosen: readonly Card[],
  recipient: string | null
): Passing | undefined {
  if (props.hand === null) return undefined;
  const cards =
    props.commitment === null ? chosen : (parseCards(props.commitment) ?? []);
  return {
    size: passSize(props.position),
    label: passHeadingTo(
      directionOf(props.position),
      props.commitment !== null,
      recipient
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

function moonPrompt(board: GameBoardProps): MoonChoicePrompt | undefined {
  const decoded = decodeHearts(board.position);
  if (decoded?.phase !== 'moon' || !board.interactive) return undefined;
  const shot = moonShot(decoded);
  if (shot === null || shot.shooter !== seatOfSide(board.orientation))
    return undefined;
  const rules = positionRules(decoded);
  const swing = dealPoints(rules) * (shot.kind === 'sun' ? 2 : 1);
  return {
    title: shot.kind === 'sun' ? t`You shot the sun!` : t`You shot the moon!`,
    subtitle: t`Choose whether to add ${swing} points to every opponent or subtract ${swing} from your score.`,
    addLabel: t`Add +${swing} to opponents`,
    subLabel: t`Subtract −${swing} from your score`,
    onAdd: () => board.onAction('moon:add'),
    onSub: () => board.onAction('moon:sub'),
    addTestId: `${board.testId}-moon-add`,
    subTestId: `${board.testId}-moon-sub`,
  };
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
    if (isCard(card))
      setSelected((now) => togglePassCard(passSize(props.position), now, card));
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
function claimControl(board: GameBoardProps): DealAction | undefined {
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
    enabled: true,
    testId: board.testId + '-claim',
    onActivate: () => board.onAction('claim'),
  };
}
function useTable(props: GameBoardProps) {
  const view = useHeartsViews();
  const { chosen, choose, sending, setSending, picked, playPicked } =
    usePassSelection(props, view.confirmPlay);
  const players = useSeatPlayers();
  const nameOf = (side: GameSide) => players?.nameOf(side) ?? null;
  const review = useTrickReview(() => props.position, nameOf);
  const seats = createMemo(() =>
    tableSeats(
      {
        position: review.shown(),
        orientation: props.orientation,
        committed: props.committed,
        testId: props.testId,
        hand: props.hand,
      },
      players?.content,
      view.table()
    )
  );
  const hand = useHandCards(
    props,
    view.hand,
    () => (isPassing(props.position) ? chosen() : pickedCards(picked())),
    sending
  );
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
export function HeartsBoard(props: GameBoardProps): JSX.Element {
  const table = useTable(props);
  const { review, view, nameOf, players } = table;
  const action = () =>
    review.reviewing() ? undefined : (table.action() ?? claimControl(props));
  useForcedPlay(
    props,
    () => view.forced() && !view.confirmPlay() && !review.reviewing()
  );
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
      action={action()}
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
