import {
  type Card,
  dealPoints,
  isCard,
  parseCards,
} from '@libs/hearts-shared-ts/hearts-cards';
import { cardsPerPass } from '@libs/hearts-shared-ts/hearts-limits';
import {
  decodeHearts,
  HEARTS_SIDES,
  type HeartsPosition,
  positionRules,
  seatOfSide,
} from '@libs/hearts-shared-ts/hearts-position';
import {
  legalCards,
  moonShot,
  seatToPlay,
} from '@libs/hearts-shared-ts/hearts-tricks';
import { JACK_OF_DIAMONDS_BONUS } from '@libs/hearts-shared-ts/hearts-variants';
import { t } from '@lingui/core/macro';
import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@pkgs/clock-client-ts/solid';
import type { MoonChoicePrompt } from '@pkgs/hearts-board-client-ts/deal';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GamePlayerName } from '@pkgs/turn-game-shared-ts/game-frame';
import type { GameBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from 'solid-js';
import { heartsSeatName } from './hearts-copy';

export function moonPrompt(
  board: GameBoardProps,
  commit: (action: string) => void = board.onAction
): MoonChoicePrompt | undefined {
  const decoded = decodeHearts(board.position);
  if (decoded?.phase !== 'moon' || !board.interactive) return undefined;
  const shot = moonShot(decoded);
  if (shot === null || shot.shooter !== seatOfSide(board.orientation))
    return undefined;
  const rules = positionRules(decoded);
  const swing = dealPoints(rules) * (shot.kind === 'sun' ? 2 : 1);
  return {
    title: shot.kind === 'sun' ? t`You shot the sun!` : t`You shot the moon!`,
    subtitle:
      shot.kind === 'sun'
        ? t`You took every trick this deal. Choose how it counts.`
        : t`You took every point this deal. Choose how it counts.`,
    addLabel: t`Add ${swing} to each opponent`,
    subLabel: t`Subtract ${swing} from my score`,
    onAdd: () => commit('moon:add'),
    onSub: () => commit('moon:sub'),
    addTestId: `${board.testId}-moon-add`,
    subTestId: `${board.testId}-moon-sub`,
  };
}

function sweepKind(total: number, points: number, sun: boolean) {
  if (sun && [6 * points, -2 * points].includes(total)) return 'sun';
  if ([3 * points, -points].includes(total)) return 'moon';
  return null;
}

export function sweepResult(
  text: string,
  nameOf: GamePlayerName,
  reviewing = false
) {
  if (reviewing) return undefined;
  const game = decodeHearts(text);
  if (!game?.last || (game.phase !== 'done' && game.plays.length))
    return undefined;
  const rules = positionRules(game);
  const total =
    game.last.reduce((sum, n) => sum + n, 0) -
    (rules.jackOfDiamonds ? JACK_OF_DIAMONDS_BONUS : 0);
  const kind = sweepKind(total, dealPoints(rules), rules.shootTheSun);
  if (!kind) return undefined;
  const shooter = HEARTS_SIDES[game.last.indexOf(Math.min(...game.last))];
  if (!shooter) return undefined;
  const who = nameOf(shooter) ?? heartsSeatName(shooter);
  return kind === 'sun' ? t`${who} shot the sun!` : t`${who} shot the moon!`;
}

export function isPassing(position: string): boolean {
  return decodeHearts(position)?.phase === 'pass';
}

export function passSize(text: string): number {
  const game = decodeHearts(text);
  return game ? cardsPerPass(positionRules(game)) : 3;
}

export function applyOptimisticPlay(
  shown: HeartsPosition | null,
  card: Card | null
): HeartsPosition | null {
  if (card === null || shown === null) return shown;
  return { ...shown, plays: [...shown.plays, card] };
}

export function pickedCards(card: Card | null): readonly Card[] {
  return card === null ? [] : [card];
}

function togglePassCard(
  count: number,
  cards: readonly Card[],
  card: Card
): readonly Card[] {
  if (cards.includes(card)) return cards.filter((other) => other !== card);
  return cards.length < count ? [...cards, card] : cards;
}

export function useDeferredHeartsCommit(board: GameBoardProps) {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  const resetKey = createMemo(
    () =>
      `${board.position}\0${board.hand ?? ''}\0${board.commitment ?? ''}\0${board.syncKey}`
  );
  const [optimisticCard, setOptimisticCard] = createSignal<Card | null>(() => {
    resetKey();
    return null;
  });
  const [pendingAction, setPendingAction] = createSignal<boolean>(() => {
    resetKey();
    return false;
  });
  let generation = 0;
  let stopCommit = (): void => undefined;
  const cancelCommit = (): void => {
    generation += 1;
    stopCommit();
    stopCommit = () => undefined;
  };
  onCleanup(cancelCommit);
  createEffect(resetKey, (next, previous) => {
    if (previous !== undefined && next !== previous) cancelCommit();
  });
  const deliver = (action: string, card?: Card): void => {
    if (untrack(pendingAction)) return;
    if (!frame?.synchronizedWithPaint || timers === undefined) {
      board.onAction(action);
      return;
    }
    setPendingAction(true);
    if (card !== undefined) setOptimisticCard(card);
    cancelCommit();
    const expected = generation;
    stopCommit = afterPaint(frame, timers, () => {
      stopCommit = () => undefined;
      if (generation === expected) board.onAction(action);
    });
  };
  const playCard = (card: string, held: readonly Card[]): void => {
    const decoded = decodeHearts(board.position);
    const optimistic =
      isCard(card) &&
      decoded?.phase === 'play' &&
      seatToPlay(decoded) === seatOfSide(board.orientation) &&
      legalCards(decoded, seatOfSide(board.orientation), held).includes(card)
        ? card
        : undefined;
    deliver(card, optimistic);
  };
  return { optimisticCard, pendingAction, deliver, playCard };
}

export function usePassSelection(
  props: GameBoardProps,
  confirmPlay: () => boolean,
  commit: ReturnType<typeof useDeferredHeartsCommit>
) {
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
    if (!props.interactive || sending() || commit.pendingAction()) return;
    if (!isPassing(props.position)) {
      if (!confirmPlay()) {
        cues.feel?.('card-play');
        commit.playCard(card, held());
      } else if (isCard(card)) setPicked((now) => (now === card ? null : card));
      return;
    }
    if (isCard(card))
      setSelected((now) => togglePassCard(passSize(props.position), now, card));
  };
  const playPicked = (): void => {
    if (commit.pendingAction()) return;
    const card = picked();
    if (card !== null && held().includes(card)) {
      cues.feel?.('card-play');
      commit.playCard(card, held());
    }
  };
  return { chosen, choose, sending, setSending, picked, playPicked };
}
