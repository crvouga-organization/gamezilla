import { parseHeartsAction } from '@libs/hearts-shared-ts/hearts-actions';
import {
  type Card,
  cardPoints,
  parseCards,
  QUEEN_OF_SPADES,
  rankOf,
  suitOf,
} from '@libs/hearts-shared-ts/hearts-cards';
import {
  type HardPlayReason,
  suggestHardMove,
} from '@libs/hearts-shared-ts/hearts-hard-bot';
import {
  decodeHearts,
  type HeartsPosition,
  type Seat,
  sideOfSeat,
} from '@libs/hearts-shared-ts/hearts-position';
import {
  currentTrick,
  legalCards,
  seatsOfPlays,
  seatToPlay,
  takenPoints,
  trickWinner,
} from '@libs/hearts-shared-ts/hearts-tricks';
import { t } from '@lingui/core/macro';
import type {
  CompanionMood,
  MoveGrade,
  MoveVerdict,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type { RecordedMove } from '@pkgs/turn-game-shared-ts/game-rules';
import { cardName } from './hearts-copy';

export type DealPlayEntry = {
  readonly lead: Seat;
  readonly plays: readonly Card[];
};

type ProvenHand = {
  readonly cards: readonly Card[];
  readonly complete: boolean;
};

type VerdictArgs = {
  readonly ply: number;
  readonly side: MoveVerdict['side'];
  readonly label: string;
  readonly grade: MoveGrade;
  readonly accuracy: number;
  readonly share: number;
  readonly message: string;
  readonly topic: string;
  readonly better: MoveVerdict['better'];
};

function dealPlaysForMove(
  move: RecordedMove,
  before: HeartsPosition
): readonly Card[] {
  const parsed = parseHeartsAction(move.action ?? '');
  const after = decodeHearts(move.after);
  if (before.plays.length === 51 && parsed?.kind === 'card') {
    return [...before.plays, parsed.card];
  }
  if (
    after &&
    after.deal === before.deal &&
    after.plays.length > before.plays.length
  ) {
    return after.plays;
  }
  return parsed?.kind === 'card'
    ? [...before.plays, parsed.card]
    : before.plays;
}

export function collectDeals(
  moves: readonly RecordedMove[]
): ReadonlyMap<number, DealPlayEntry> {
  const deals = new Map<number, DealPlayEntry>();
  for (const move of moves) {
    const before = decodeHearts(move.before);
    if (before?.phase !== 'play' || before.lead === null) {
      continue;
    }
    const plays = dealPlaysForMove(move, before);
    const known = deals.get(before.deal);
    if (!known || plays.length > known.plays.length) {
      deals.set(before.deal, { lead: before.lead, plays });
    }
  }
  return deals;
}

function reconstructHand(
  deals: ReadonlyMap<number, DealPlayEntry>,
  before: HeartsPosition,
  seat: Seat
): ProvenHand {
  const entry = deals.get(before.deal);
  if (!entry || entry.plays.length <= before.plays.length) {
    return { cards: [], complete: false };
  }
  const seats = seatsOfPlays({
    ...before,
    lead: entry.lead,
    plays: [...entry.plays],
  });
  const cards = entry.plays.filter(
    (_, index) => index >= before.plays.length && seats[index] === seat
  );
  return { cards, complete: entry.plays.length === 52 };
}

function topicForReason(
  reason: HardPlayReason | undefined,
  before: HeartsPosition
): string {
  if (reason === 'pass') return 'heartsPass';
  if (reason === 'qos-dump' || reason === 'moon-defense') return 'heartsRisk';
  if (reason === 'forced-dump') return 'heartsLast';
  const trick = currentTrick(before);
  if (!trick || trick.cards.length === 4) {
    return reason === 'qos-flush' ? 'heartsLead' : 'heartsBroken';
  }
  return trick.cards.length === 3 ? 'heartsLast' : 'heartsFollow';
}

export function explainHardReason(
  reason: HardPlayReason | undefined,
  card: Card
): string {
  const label = cardName(card);
  switch (reason) {
    case 'qos-dump':
      return t`Play ${label}—a higher spade already holds the trick.`;
    case 'qos-flush':
      return t`Lead ${label} to smoke out the queen of spades.`;
    case 'moon-defense':
      return t`Play ${label} to stop the shoot-the-moon attempt.`;
    case 'moon-offense':
      return t`Lead ${label} to keep winning tricks for the moon.`;
    case 'forced-dump':
      return t`Already taking the trick safely—shed ${label} from the top.`;
    case 'duck':
      return t`Play ${label} below the winning card to avoid the trick.`;
    case 'discard':
      return t`Void in the led suit—shed danger with ${label}.`;
    default:
      return t`Play ${label} to keep pressure off your hand.`;
  }
}

function winsTrick(before: HeartsPosition, seat: Seat, card: Card): boolean {
  const trick = currentTrick(before);
  if (!trick || trick.cards.length >= 4) return false;
  return (
    trickWinner({ leader: trick.leader, cards: [...trick.cards, card] }) ===
    seat
  );
}

function assessFormatOrDuck(args: {
  readonly before: HeartsPosition;
  readonly played: Card;
  readonly best: Card;
  readonly reason: HardPlayReason | undefined;
}): {
  readonly grade: MoveGrade;
  readonly accuracy: number;
  readonly topic: string;
  readonly msg: string;
} {
  const { before, played, best, reason } = args;
  const format = before.format ?? 'classic';
  const ptGap = cardPoints(played, format) - cardPoints(best, format);
  if (format === 'spot' && ptGap >= 4) {
    return {
      grade: ptGap >= 8 ? 'blunder' : 'mistake',
      accuracy: Math.max(30, 86 - ptGap * 4),
      topic: 'heartsRisk',
      msg: t`Spot Hearts values each pip—${cardName(best)} saves ${ptGap} points here.`,
    };
  }
  if (currentTrick(before)?.cards.length === 3 && reason === 'duck') {
    return {
      grade: 'mistake',
      accuracy: 45,
      topic: 'heartsRisk',
      msg: t`Playing last lets you duck under the winning card with ${cardName(best)}.`,
    };
  }
  return {
    grade: ptGap > 0 ? 'mistake' : 'inaccuracy',
    accuracy: ptGap > 0 ? 55 : 78,
    topic: topicForReason(reason, before),
    msg: explainHardReason(reason, best),
  };
}

function assessPlayMistake(args: {
  readonly before: HeartsPosition;
  readonly seat: Seat;
  readonly played: Card;
  readonly best: Card;
  readonly reason: HardPlayReason | undefined;
}): {
  readonly grade: MoveGrade;
  readonly accuracy: number;
  readonly topic: string;
  readonly msg: string;
} {
  const { before, seat, played, best, reason } = args;
  if (played === QUEEN_OF_SPADES && winsTrick(before, seat, played)) {
    return {
      grade: 'blunder',
      accuracy: 20,
      topic: 'heartsRisk',
      msg: t`Eating your own queen of spades costs avoidable points—${cardName(best)} dodges her.`,
    };
  }
  if (reason === 'moon-defense') {
    return {
      grade: 'blunder',
      accuracy: 25,
      topic: 'heartsRisk',
      msg: t`An opponent holds every point taken so far. ${cardName(best)} blocks the moon shoot.`,
    };
  }
  return assessFormatOrDuck(args);
}

function seatPointShare(after: HeartsPosition | null): number {
  if (!after) return 0.5;
  const taken = takenPoints(after);
  const south = taken[0] ?? 0;
  const others = ((taken[1] ?? 0) + (taken[2] ?? 0) + (taken[3] ?? 0)) / 3;
  return 0.5 + 0.4 * Math.tanh((others - south) / 10);
}

function makeVerdict(args: VerdictArgs): MoveVerdict {
  const mood: CompanionMood = args.better
    ? 'concerned'
    : args.grade === 'great'
      ? 'delighted'
      : 'pleased';
  const note = args.better !== null || args.grade === 'great';
  return {
    ply: args.ply,
    side: args.side,
    label: args.label,
    grade: args.grade,
    firstSeatShare: args.share,
    score: '',
    accuracy: args.accuracy,
    better: args.better,
    mood,
    message: args.message,
    remarks: note
      ? [
          {
            topic: args.topic,
            minimumTurns: 1,
            mood,
            lines: [args.message],
            tone: args.better ? 'critique' : 'praise',
          },
        ]
      : [],
  };
}

function isGreatReason(reason: HardPlayReason | undefined): boolean {
  return (
    reason === 'qos-dump' || reason === 'moon-defense' || reason === 'qos-flush'
  );
}

function gradeOptimalPlay(args: {
  readonly ply: number;
  readonly side: MoveVerdict['side'];
  readonly label: string;
  readonly share: number;
  readonly before: HeartsPosition;
  readonly played: Card;
  readonly reason: HardPlayReason | undefined;
  readonly known: boolean;
  readonly multipleLegal: boolean;
}): MoveVerdict {
  const great = args.multipleLegal && isGreatReason(args.reason);
  const grade: MoveGrade = great
    ? 'great'
    : args.multipleLegal || args.known
      ? 'best'
      : 'good';
  return makeVerdict({
    ply: args.ply,
    side: args.side,
    label: args.label,
    grade,
    accuracy: 100,
    share: args.share,
    message: explainHardReason(args.reason, args.played),
    topic: topicForReason(args.reason, args.before),
    better: null,
  });
}

function gradeWithEngine(args: {
  readonly move: RecordedMove;
  readonly ply: number;
  readonly before: HeartsPosition;
  readonly seat: Seat;
  readonly played: Card;
  readonly held: readonly Card[];
  readonly complete: boolean;
}): MoveVerdict {
  const { move, ply, before, seat, played, held, complete } = args;
  const legal = legalCards(before, seat, held);
  const side = sideOfSeat(seat);
  const share = seatPointShare(decodeHearts(move.after));
  const label = move.label || cardName(played);
  const suggestion = suggestHardMove(before, held);
  const best = parseCards(suggestion?.action ?? '')?.[0] ?? null;
  if (best === null || best === played || (!complete && legal.length <= 1)) {
    return gradeOptimalPlay({
      ply,
      side,
      label,
      share,
      before,
      played,
      reason: suggestion?.reason,
      known: complete,
      multipleLegal: legal.length >= 2,
    });
  }
  const issue = assessPlayMistake({
    before,
    seat,
    played,
    best,
    reason: suggestion?.reason,
  });
  return makeVerdict({
    ply,
    side,
    label,
    grade: issue.grade,
    accuracy: issue.accuracy,
    share,
    message: issue.msg,
    topic: issue.topic,
    better: { action: best, label: cardName(best), reason: issue.msg },
  });
}

export function verdictForPlay(
  move: RecordedMove,
  ply: number,
  before: HeartsPosition,
  deals: ReadonlyMap<number, DealPlayEntry>
): MoveVerdict | null {
  const seat = seatToPlay(before);
  const parsed = parseHeartsAction(move.action ?? '');
  if (seat === null || parsed?.kind !== 'card') return null;
  const played = parsed.card;
  const { cards, complete } = reconstructHand(deals, before, seat);
  const held = cards.includes(played) ? cards : [played, ...cards];
  const legal = legalCards(before, seat, held);
  if (complete && legal.length === 1) {
    return makeVerdict({
      ply,
      side: sideOfSeat(seat),
      label: move.label || cardName(played),
      grade: 'forced',
      accuracy: 100,
      share: seatPointShare(decodeHearts(move.after)),
      message: t`Only one legal card remained in this suit.`,
      topic: 'heartsFollow',
      better: null,
    });
  }
  return gradeWithEngine({
    move,
    ply,
    before,
    seat,
    played,
    held,
    complete,
  });
}

function passQuality(cards: readonly Card[]): {
  readonly grade: MoveGrade;
  readonly accuracy: number;
  readonly bad: boolean;
  readonly message: string;
} {
  const danger = cards.filter(
    (c) => c === QUEEN_OF_SPADES || rankOf(c) >= 11
  ).length;
  const lowHearts = cards.filter(
    (c) => suitOf(c) === 'H' && rankOf(c) <= 5
  ).length;
  if (lowHearts >= 2 && danger === 0) {
    return {
      grade: 'mistake',
      accuracy: 60,
      bad: true,
      message: t`Passing low hearts sacrifices safe ducking cards—pass high honors or void a suit.`,
    };
  }
  if (cards.includes(QUEEN_OF_SPADES) || danger >= 2) {
    return {
      grade: 'great',
      accuracy: 100,
      bad: false,
      message: t`Strong pass—clearing dangerous high cards keeps control.`,
    };
  }
  return {
    grade: 'good',
    accuracy: 90,
    bad: false,
    message: t`Reasonable pass before trick one.`,
  };
}

export function verdictForPass(
  move: RecordedMove,
  ply: number
): MoveVerdict | null {
  const action = move.action ?? '';
  const resolved = parseHeartsAction(action);
  if (resolved?.kind === 'pass') {
    return makeVerdict({
      ply,
      side: sideOfSeat(resolved.lead),
      label: move.label || t`Pass`,
      grade: 'book',
      accuracy: 100,
      share: 0.5,
      message: t`Cards were exchanged and the two of clubs opened the deal.`,
      topic: 'heartsPass',
      better: null,
    });
  }
  const cards = parseCards(action);
  if (cards?.length !== 3) return null;
  const quality = passQuality(cards);
  return makeVerdict({
    ply,
    side: 'white',
    label: cards.map(cardName).join(', '),
    grade: quality.grade,
    accuracy: quality.accuracy,
    share: 0.5,
    message: quality.message,
    topic: 'heartsPass',
    better: quality.bad
      ? {
          action: cards.join(''),
          label: t`high cards`,
          reason: quality.message,
        }
      : null,
  });
}
