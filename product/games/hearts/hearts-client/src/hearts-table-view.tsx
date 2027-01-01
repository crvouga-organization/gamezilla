// @io-wall-ok locale

import { plural, t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import type { GamePlayerName } from '@platform/turn-game-shared/game-frame';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type {
  Participant,
  PlayingCard,
} from '@product/hearts-board-client/deal';
import { cardPoints } from '@product/hearts-shared/card-values';
import {
  type Card,
  parseCards,
  rankOf,
  SUITS,
  suitOf,
} from '@product/hearts-shared/hearts-cards';
import {
  cardsPerPass,
  limitReached,
} from '@product/hearts-shared/hearts-limits';
import {
  decodeHearts,
  type HeartsPosition,
  type HeartsRulesConfig,
  positionRules,
} from '@product/hearts-shared/hearts-position';
import {
  currentTrick,
  moonShot,
  seatToPlay,
  type Trick,
  trickWinner,
} from '@product/hearts-shared/hearts-tricks';
import { cardRefusal, heartsBroken } from '@product/hearts-shared/legal-play';
import {
  lowestSeats,
  takenPoints,
  trickPoints,
} from '@product/hearts-shared/scoring';
import {
  passDirection,
  passTarget,
  type Seat,
  seatAfter,
  seatAt,
  seatOfSide,
  sideOfSeat,
} from '@product/hearts-shared/seating';
import type { JSX } from '@solidjs/web';
import {
  cardName,
  heartsRefusal,
  heartsSeatName,
  passInstructionTo,
  passWaiting,
  rankText,
  SUIT_NAMES,
  suitName,
} from './hearts-copy';

export function tableCard(card: Card): PlayingCard {
  return {
    id: card,
    rank: rankText(card),
    suit: SUIT_NAMES[suitOf(card)],
    suitName: suitName(suitOf(card)),
    label: cardName(card),
  };
}

export type TableView = {
  readonly dealPoints: boolean;
};

export type HandView = {
  readonly penaltyMarks: boolean;
  readonly highFirst?: boolean;
  readonly playableFirst: boolean;
  readonly confirmPlay: boolean;
};

function seatFacts(held: number, score: number, taken?: number): string[] {
  const facts = [
    plural(held, { one: '# card', other: '# cards' }),
    t`Score ${score}`,
  ];
  if (taken !== undefined)
    facts.push(taken < 0 ? t`This deal ${taken}` : t`This deal +${taken}`);
  return facts;
}

function trickGain(cards: readonly Card[], rules: HeartsRulesConfig): string {
  const points = trickPoints(cards, rules);
  if (points < 0) return t`This trick ${points}`;
  return t`This trick +${points}`;
}

function seatDealScores(position: HeartsPosition) {
  return position.phase === 'done' ? position.last : takenPoints(position);
}

type SeatsBoard = Pick<
  GameBoardProps,
  'orientation' | 'committed' | 'testId' | 'hand' | 'seats'
> & { readonly position: HeartsPosition | null; readonly ended?: boolean };

export function listedPlayerName(
  seats: GameBoardProps['seats'],
  side: GameSide
): string | null {
  const name = seats?.find((seat) => seat.side === side)?.name?.trim();
  if (!name) return null;
  const prefix = name.slice(0, 8);
  const ambiguous = seats?.some(
    (seat) => seat.side !== side && seat.name?.trim().slice(0, 8) === prefix
  );
  return ambiguous ? t`${heartsSeatName(side)} · ${name}` : name;
}

function seatTurn(
  board: SeatsBoard,
  position: HeartsPosition,
  seat: Seat
): Pick<Participant, 'status' | 'active'> {
  if (board.ended) return { active: false };
  if (position.phase !== 'pass')
    return { active: seatToPlay(position) === seat };
  return board.committed.includes(sideOfSeat(seat))
    ? { status: t`Passed`, active: false }
    : { status: t`Choosing`, active: true };
}

export function tableSeats(
  board: SeatsBoard,
  player?: (side: GameSide) => JSX.Element | undefined,
  view: TableView = { dealPoints: true }
): readonly Participant[] {
  const position = board.position;
  if (position === null) return [];
  const near = seatOfSide(board.orientation);
  const trick = currentTrick(position);
  const priorTricks = (position.plays.length - (trick?.cards.length ?? 0)) / 4;
  const points = view.dealPoints ? seatDealScores(position) : undefined;
  const taker = trick?.cards.length === 4 ? trickWinner(trick) : null;
  return ([0, 1, 2, 3] as const).map((offset) => {
    const seat = seatAfter(near, offset);
    const side = sideOfSeat(seat);
    const played = trick?.cards[(seat - trick.leader + 4) % 4];
    const direction = heartsSeatName(side);
    const held =
      position.phase === 'done'
        ? 0
        : 13 - priorTricks - Number(played !== undefined);
    return {
      turnOffset: offset,
      name:
        offset === 0 && board.hand !== null
          ? t`${direction} (you)`
          : (listedPlayerName(board.seats, side) ?? direction),
      facts: seatFacts(held, position.scores[seat] ?? 0, points?.[seat]),
      ...seatTurn(board, position, seat),
      player: player?.(side),
      played: played === undefined ? null : tableCard(played),
      won: taker === seat ? t`Took it` : undefined,
      gain:
        taker === seat && trick
          ? trickGain(trick.cards, positionRules(position))
          : undefined,
      testId: `${board.testId}-seat-${side}`,
    };
  });
}

function passingProgress(
  committed: readonly GameSide[],
  nameOf: GamePlayerName
): string {
  if (committed.length === 0) return t`Nobody has passed yet.`;
  const names = committed.map((side) => playerName(side, nameOf));
  const last = names.at(-1) ?? '';
  if (names.length === 1) return t`${last} has passed.`;
  const head = names.slice(0, -1).join(', ');
  return t`${head} and ${last} have passed.`;
}

function namedScores(
  scores: readonly number[],
  nameOf: GamePlayerName
): string {
  return scores
    .map((score, index) => {
      const seat = present(seatAt(index), 'the seat of a score');
      const name = playerName(sideOfSeat(seat), nameOf);
      return t`${name} ${score}`;
    })
    .join(', ');
}

function finalResult(position: HeartsPosition, nameOf: GamePlayerName): string {
  const scores = namedScores(position.scores, nameOf);
  const winners = lowestSeats(position.scores).map((seat) =>
    playerName(sideOfSeat(seat), nameOf)
  );
  const last = winners.at(-1) ?? '';
  if (winners.length === 1)
    return t`The game is over. Final scores: ${scores}. ${last} wins.`;
  const head = winners.slice(0, -1).join(', ');
  return t`The game is over. Final scores: ${scores}. ${head} and ${last} win.`;
}

function lastDeal(position: HeartsPosition, nameOf: GamePlayerName): string {
  if (position.last === null || position.plays.length > 0) return '';
  const added = namedScores(position.last, nameOf);
  return limitReached(position.scores, positionRules(position))
    ? t`Tied for the lowest score, so play goes on. Last deal added: ${added}.`
    : t`Last deal added: ${added}.`;
}

function playerName(side: GameSide, nameOf: GamePlayerName): string {
  const name = nameOf(side)?.trim();
  return name === undefined || name === '' ? heartsSeatName(side) : name;
}

export function passRecipient(
  position: string,
  viewer: GameSide | null,
  nameOf: GamePlayerName
): string | null {
  const decoded = decodeHearts(position);
  if (viewer === null || decoded === null) return null;
  const rules = positionRules(decoded);
  if (rules.passing === 'none' || passDirection(decoded.deal) === 'hold')
    return null;
  const target = passTarget(seatOfSide(viewer), decoded.deal, rules);
  return playerName(sideOfSeat(target), nameOf);
}

export function heartsWaiting(
  board: Pick<
    GameBoardProps,
    'position' | 'hand' | 'orientation' | 'finalPosition'
  >,
  nameOf: GamePlayerName
): string | undefined {
  const position = decodeHearts(board.position);
  if (board.hand === null || board.finalPosition !== undefined)
    return undefined;
  if (position?.phase === 'moon') {
    const shooter = seatToPlay(position);
    if (shooter === null || shooter === seatOfSide(board.orientation))
      return undefined;
    const who = playerName(sideOfSeat(shooter), nameOf);
    return t`Waiting for ${who} to choose how to score the moon.`;
  }
  if (position?.phase !== 'play') return undefined;
  const deciding = seatToPlay(position);
  if (deciding === null || deciding === seatOfSide(board.orientation))
    return undefined;
  const next = playerName(sideOfSeat(deciding), nameOf);
  return t`Not your turn. ${next} plays next.`;
}

type CenterBoard = Pick<
  GameBoardProps,
  'position' | 'commitment' | 'committed' | 'finalPosition'
>;

type CenterView = {
  readonly board: CenterBoard;
  readonly viewer: GameSide | null;
  readonly nameOf: GamePlayerName;
  readonly boardDetail: boolean;
};

function passCenter(
  view: CenterView,
  position: HeartsPosition,
  summary: string
): string {
  const progress = passingProgress(view.board.committed, view.nameOf);
  const rules = positionRules(position);
  const instruction = passInstructionTo(
    rules.passing === 'none' ? 'hold' : passDirection(position.deal),
    passRecipient(view.board.position, view.viewer, view.nameOf),
    cardsPerPass(rules)
  );
  const now =
    view.board.commitment === null
      ? `${instruction} ${progress}`
      : `${passWaiting()} ${progress}`;
  return `${summary} ${now}`.trim();
}

function trickOutcome(view: CenterView, winner: Seat, winning: Card): string {
  const taker = playerName(sideOfSeat(winner), view.nameOf);
  const named = cardName(winning);
  const card = `${named.charAt(0).toLocaleLowerCase()}${named.slice(1)}`;
  return sideOfSeat(winner) === view.viewer
    ? t`You took the trick with the ${card} and lead.`
    : t`${taker} took the trick with the ${card} and leads.`;
}

function trickWonCenter(
  view: CenterView,
  trick: Trick,
  winner: Seat,
  winning: Card
): string {
  const outcome = trickOutcome(view, winner, winning);
  if (!view.boardDetail) return outcome;
  const decoded = decodeHearts(view.board.position);
  const points = trickPoints(
    trick.cards,
    decoded === null
      ? positionRules({ format: 'classic' })
      : positionRules(decoded)
  );
  const detail =
    points < 0
      ? t`This trick subtracted ${Math.abs(points)} deal points.`
      : plural(points, {
          one: 'This trick added # deal point.',
          other: 'This trick added # deal points.',
        });
  return `${outcome} ${detail}`;
}

function leadCenter(
  view: CenterView,
  position: HeartsPosition,
  summary: string
): string {
  const deciding = seatToPlay(position);
  const next =
    deciding === null ? '' : playerName(sideOfSeat(deciding), view.nameOf);
  const broken = heartsBroken(position) ? t`Hearts are broken.` : '';
  const turn =
    deciding !== null && sideOfSeat(deciding) === view.viewer
      ? t`Your turn.`
      : t`${next} to play.`;
  return [view.board.finalPosition === undefined && turn, broken, summary]
    .filter(Boolean)
    .join(' ');
}

function playCenter(
  view: CenterView,
  position: HeartsPosition,
  summary: string
): string {
  const trick = currentTrick(position);
  const winner = trick?.cards.length === 4 ? trickWinner(trick) : null;
  const winning =
    !trick || winner === null
      ? undefined
      : trick.cards[(winner - trick.leader + 4) % 4];
  if (!trick || winner === null || winning === undefined)
    return leadCenter(view, position, summary);
  return trickWonCenter(view, trick, winner, winning);
}

function moonCenter(view: CenterView, position: HeartsPosition): string {
  const shot = moonShot(position);
  if (shot === null) return '';
  const who = playerName(sideOfSeat(shot.shooter), view.nameOf);
  const isViewer = sideOfSeat(shot.shooter) === view.viewer;
  if (shot.kind === 'sun')
    return isViewer
      ? t`You shot the sun! Choose how to score it.`
      : t`${who} shot the sun and is choosing how to score it.`;
  return isViewer
    ? t`You shot the moon! Choose how to score it.`
    : t`${who} shot the moon and is choosing how to score it.`;
}

function endedCenter(
  view: CenterView,
  position: HeartsPosition,
  summary: string
) {
  if (
    position.phase !== 'pass' ||
    view.board.finalPosition !== view.board.position
  )
    return summary;
  const ended = t`Game ended before the pass.`;
  return view.boardDetail || !summary ? ended : `${ended} ${summary}`;
}

export function tableCenter(
  board: CenterBoard,
  viewer: GameSide | null,
  nameOf: GamePlayerName,
  boardDetail = false
): string {
  const position = decodeHearts(board.position);
  if (position === null) return '';
  if (position.phase === 'done') return finalResult(position, nameOf);
  const view: CenterView = { board, viewer, nameOf, boardDetail };
  const summary = lastDeal(position, nameOf);
  if (board.finalPosition !== undefined && position.phase !== 'play')
    return endedCenter(view, position, summary);
  if (position.phase === 'moon') return moonCenter(view, position);
  if (position.phase === 'pass') return passCenter(view, position, summary);
  return playCenter(view, position, summary);
}

function penaltyValue(card: Card, rules: HeartsRulesConfig) {
  const points = cardPoints(card, rules);
  if (points === 0) return undefined;
  if (points < 0)
    return {
      kind: 'bonus' as const,
      value: points,
      label: t`${points} bonus points`,
    };
  return {
    kind: 'penalty' as const,
    value: points,
    label: plural(points, {
      one: '# penalty point',
      other: '# penalty points',
    }),
  };
}

function refusalText(
  position: HeartsPosition,
  reason: string
): string | undefined {
  const led = currentTrick(position)?.cards[0];
  if (reason !== 'follow suit' || led === undefined)
    return heartsRefusal(reason);
  const suit = suitName(suitOf(led));
  return t`You must follow suit: ${suit} were led.`;
}

function highFirst(a: Card, b: Card): number {
  return (
    SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || rankOf(b) - rankOf(a)
  );
}

function orderedHand(hand: string | null, view: HandView) {
  const held = parseCards(hand ?? '') ?? [];
  return view.highFirst ? held.sort(highFirst) : held;
}

export function handCards(
  board: Pick<
    GameBoardProps,
    | 'position'
    | 'hand'
    | 'interactive'
    | 'commitment'
    | 'orientation'
    | 'finalPosition'
  >,
  selected: readonly string[],
  view: HandView = {
    penaltyMarks: true,
    playableFirst: true,
    confirmPlay: false,
  }
) {
  const position = decodeHearts(board.position);
  const held = orderedHand(board.hand, view);
  const passing = position?.phase === 'pass';
  const passed = parseCards(board.commitment ?? '') ?? [];
  const chosen = board.commitment === null ? selected : passed;
  const seat = seatOfSide(board.orientation);
  const myTurn =
    board.finalPosition === undefined &&
    position?.phase === 'play' &&
    seatToPlay(position) === seat;
  const refusal = (card: Card): string | undefined => {
    if (!myTurn) return undefined;
    const reason = cardRefusal(position, seat, held, card);
    return reason === null ? undefined : refusalText(position, reason);
  };
  const selecting = passing || view.confirmPlay;
  const rules =
    position === null
      ? positionRules({ format: 'classic' })
      : positionRules(position);
  const cards = held.map((card) => {
    const reason = refusal(card);
    return {
      ...tableCard(card),
      result: view.penaltyMarks ? penaltyValue(card, rules) : undefined,
      enabled: passing
        ? board.interactive && board.commitment === null
        : board.interactive && reason === undefined,
      selected: selecting ? chosen.includes(card) : null,
      refusal: reason,
    };
  });
  return view.playableFirst
    ? cards.sort(
        (a, b) =>
          Number(a.refusal !== undefined) - Number(b.refusal !== undefined)
      )
    : cards;
}
