import type { Account, Aspect } from './account';
import { differencesBetween } from './account';

export type Doubt = {
  readonly invariant: string;
  readonly claim: string;
  readonly evidence: Readonly<Record<string, unknown>>;
};

export type Doubts = {
  readonly raise: (doubt: Doubt) => void;
  readonly about: (invariant: string) => Doubt | null;
  readonly all: () => readonly Doubt[];
};

export function createDoubts(): Doubts {
  const raised: Doubt[] = [];
  return {
    raise: (doubt) => {
      raised.push(doubt);
    },
    about: (invariant) =>
      raised.find((doubt) => doubt.invariant === invariant) ?? null,
    all: () => raised,
  };
}

export const INVARIANT = {
  oneResult: 'matched-game.one-final-result',
  movesStay: 'matched-game.accepted-moves-count-once-and-stay',
  turns: 'matched-game.turn-passes-in-order',
  thinking: 'matched-game.thinking-time-is-charged-to-the-side-to-move',
  flag: 'matched-game.clock-decides-when-the-time-is-used-up',
  seats: 'matched-game.computer-plays-only-for-people-who-left',
  draws: 'matched-game.draw-needs-everybody',
  setups: 'matched-game.setup-is-chosen-once',
  answers: 'matched-command.answer-says-what-happened',
  record: 'matched-game.record-keeps-what-the-room-decided',
  oldNews: 'matched-game.old-news-changes-nothing',
  rooms: 'match-room.never-fails-by-itself',
  rematches: 'matched-rematch.needs-everybody-and-passes-the-sides-on',
  beginnings: 'matched-game.begins-fresh-for-people-who-waited',
  oneGame: 'matched-person.is-in-one-unfinished-game',
  range: 'opponent-search.pairs-people-who-accept-each-other',
  sides: 'opponent-search.first-side-is-shared-fairly',
  searchEnds: 'opponent-search.ends-with-a-game-or-a-stop',
  assignment: 'opponent-search.every-seat-receives-the-same-match',
  ratings: 'matched-rating.moves-once-the-right-way',
  notices: 'matched-notice.tells-its-people-the-truth-and-stays-dismissed',
  noticesArrive: 'matched-notice.arrives-and-leaves-in-time',
  shownAlike: 'matched-game.everybody-is-shown-what-happened',
  recordCatchesUp: 'matched-game.result-reaches-the-record',
  endsByItself: 'matched-game.clock-ends-it-without-anybody-looking',
  alwaysAnswered: 'matched-command.is-always-answered',
  paired: 'opponent-search.compatible-people-are-paired',
  roomRests: 'match-room.rests-once-the-game-is-over',
  roomEmpties: 'match-room.keeps-nothing-of-a-game-that-is-over',
  outboxEmpty: 'matched-outbox.runs-empty-within-its-tries',
} as const;

type Meaning = readonly [invariant: string, claim: string];

const MEANINGS: Readonly<Record<Aspect, Meaning>> = {
  people: [
    INVARIANT.beginnings,
    'a matched game changes its people, choice or origin',
  ],
  ending: [
    INVARIANT.oneResult,
    'a matched game ends differently than its rules say',
  ],
  board: [
    INVARIANT.movesStay,
    'the board is not what the accepted moves made of it',
  ],
  moves: [
    INVARIANT.movesStay,
    'the count of moves is not the count of accepted moves',
  ],
  turn: [
    INVARIANT.turns,
    'the turn does not pass to the side whose turn it is',
  ],
  clock: [
    INVARIANT.thinking,
    'the clocks are not what the thinking time made of them',
  ],
  'stand-ins': [
    INVARIANT.seats,
    'the computer does not play for exactly the people who left',
  ],
  'time for the turn': [
    INVARIANT.seats,
    'the time for a turn is not what its side should have',
  ],
  setups: [
    INVARIANT.setups,
    'the people who are ready are not those who chose',
  ],
  'draw offer': [
    INVARIANT.draws,
    'a draw offer is not what its people made of it',
  ],
  'rematch offer': [
    INVARIANT.rematches,
    'a rematch offer is not what its people made of it',
  ],
};

const BY_THE_CLOCK: ReadonlySet<string> = new Set([
  'setup missed',
  'first move missed',
  'timeout',
  'timeout vs insufficient material',
]);

function clockMeaning(due: boolean, fell: boolean): Meaning {
  if (!due)
    return [
      INVARIANT.flag,
      'the clock ends a matched game before the time is used up',
    ];
  return [
    INVARIANT.flag,
    fell
      ? 'the clock ends a matched game the wrong way'
      : 'a matched game goes on although the time is used up',
  ];
}

function endingMeaning(expected: Account, actual: Account): Meaning {
  const due = BY_THE_CLOCK.has(expected.ending?.reason ?? '');
  const fell = BY_THE_CLOCK.has(actual.ending?.reason ?? '');
  if (due || fell) return clockMeaning(due, fell);
  if (actual.ending === null)
    return [
      INVARIANT.oneResult,
      'a matched game goes on although it was ended',
    ];
  if (actual.ending.reason === 'agreement')
    return [
      INVARIANT.draws,
      'a matched game is drawn although not everybody agreed',
    ];
  return [
    INVARIANT.oneResult,
    expected.ending === null
      ? 'a matched game ends although nothing ended it'
      : 'a matched game ends with another result than it should',
  ];
}

export function compareAccounts(
  doubts: Doubts,
  {
    was,
    expected,
    actual,
  }: Readonly<Record<'was' | 'expected' | 'actual', Account>>,
  evidence: Readonly<Record<string, unknown>>
): void {
  const [aspect] = differencesBetween(expected, actual);
  if (aspect === undefined) return;
  const [invariant, claim] =
    aspect === 'ending' ? endingMeaning(expected, actual) : MEANINGS[aspect];
  doubts.raise({
    invariant,
    claim,
    evidence: { ...evidence, aspect, was, expected, actual },
  });
}
