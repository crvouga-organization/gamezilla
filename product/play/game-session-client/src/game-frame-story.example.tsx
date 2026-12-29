import type { GameOptionGroup } from '@platform/turn-game-shared/game-frame';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import {
  type SpacePerson,
  SpacePersonAvatar,
  SpacePersonName,
} from '@product/spaces-client/space-person-view';
import {
  AVERY as AVERY_PERSON,
  JORDAN as JORDAN_PERSON,
  MORGAN as MORGAN_PERSON,
  ROBIN as ROBIN_PERSON,
} from '@product/spaces-client/spaces-story.example';
import { fn } from 'storybook/test';
import {
  FRAME_NO_NEXT,
  FRAME_NO_PLAY,
  FRAME_NO_TABLE,
} from './game-frame-empty';
import type {
  FrameHolder,
  FramePeople,
  FramePlaySeat,
  FrameRecord,
  FrameSeat,
  FrameSetup,
  FrameSetupSeat,
  FrameStatus,
} from './game-frame-view-types';
import type { GameSessionScreenViewProps } from './game-session-screen-view';

export const PEOPLE = {
  avery: AVERY_PERSON.id,
  jordan: JORDAN_PERSON.id,
  morgan: MORGAN_PERSON.id,
  robin: ROBIN_PERSON.id,
} as const;

const SPACE_PEOPLE: ReadonlyMap<string, SpacePerson> = new Map([
  [PEOPLE.avery, AVERY_PERSON],
  [PEOPLE.jordan, JORDAN_PERSON],
  [PEOPLE.morgan, MORGAN_PERSON],
  [PEOPLE.robin, ROBIN_PERSON],
]);

export function storyPeople(
  names: Readonly<Record<string, string>> = {}
): FramePeople {
  return {
    name: (person, player) => {
      const known = SPACE_PEOPLE.get(person);
      return known === undefined ? undefined : (
        <SpacePersonName
          person={{ ...known, name: names[person] ?? known.name }}
          purpose={player ? 'player' : 'mention'}
        />
      );
    },
    avatar: (person, purpose) => {
      const known = SPACE_PEOPLE.get(person);
      return known === undefined ? undefined : (
        <SpacePersonAvatar person={known} purpose={purpose} />
      );
    },
  };
}

const LOOKS = {
  white: {
    sideLabel: 'Red circle',
    participant: { gameId: games.connectFour, side: 'white' },
  },
  black: {
    sideLabel: 'Yellow diamond',
    participant: { gameId: games.connectFour, side: 'black' },
  },
  red: {
    sideLabel: 'Third seat',
    participant: { gameId: games.connectFour, side: 'red' },
  },
  blue: {
    sideLabel: 'Fourth seat',
    participant: { gameId: games.connectFour, side: 'blue' },
  },
} as const satisfies Record<
  GameSide,
  Pick<FrameSeat, 'sideLabel' | 'participant'>
>;

export function person(name: keyof typeof PEOPLE): FrameHolder {
  return { kind: 'person', person: PEOPLE[name] };
}

export function seat(
  side: GameSide,
  holder: FrameHolder,
  plainName: string,
  clock: FrameSeat['clock'] = null
): FrameSeat {
  return { side, ...LOOKS[side], holder, plainName, clock };
}

export function playSeat(
  base: FrameSeat,
  over: Partial<FramePlaySeat> = {}
): FramePlaySeat {
  return {
    ...base,
    stat: null,
    state: null,
    standIn: false,
    committed: false,
    choosing: false,
    facts: [],
    deciding: false,
    reclaim: false,
    ...over,
  };
}

export function setupSeat(
  base: FrameSeat,
  over: Partial<FrameSetupSeat> = {}
): FrameSetupSeat {
  return {
    ...base,
    host: false,
    visiting: false,
    own: false,
    ready: false,
    invitation: null,
    canSit: false,
    canLeave: false,
    choices: null,
    ...over,
  };
}

export const AVERY = seat('white', person('avery'), 'avery');
export const JORDAN = seat('black', person('jordan'), 'jordan_plays');
export const MORGAN = seat('white', person('morgan'), 'morgan');
export const AVERY_LONG = seat(
  'white',
  person('avery'),
  'avery_the_extraordinarily_patient_strategist'
);
export const JORDAN_LONG = seat(
  'black',
  person('jordan'),
  'jordan_plays_every_single_evening_online'
);
export const LONG_NAMED_PEOPLE = storyPeople({
  [PEOPLE.avery]: AVERY_LONG.plainName,
  [PEOPLE.jordan]: JORDAN_LONG.plainName,
});
export const WATCHED_LINEUP =
  'Red circle: morgan. Yellow diamond: jordan_plays.';

export const STANDINGS = [
  {
    id: 'white',
    place: 1,
    name: 'avery',
    holder: person('avery'),
    score: null,
    you: true,
    testId: 'game-session-standing-white',
    readiness: null,
  },
  {
    id: 'black',
    place: 2,
    name: 'jordan_plays',
    holder: person('jordan'),
    score: null,
    you: false,
    testId: 'game-session-standing-black',
    readiness: null,
  },
] as const;

export const BOT = seat(
  'black',
  { kind: 'bot', level: 'medium' },
  'Bot (medium)'
);

export function status(over: Partial<FrameStatus> = {}): FrameStatus {
  return {
    lineup: 'Red circle: avery. Yellow diamond: jordan_plays.',
    description: 'Red circle to move.',
    plainTurn: true,
    actor: 'viewer',
    ready: false,
    sending: false,
    minutes: 0,
    increment: 0,
    ...over,
  };
}

export function record(moves: readonly string[]): FrameRecord {
  return {
    earlier: [],
    selection: 'live',
    turns: true,
    moves,
    perTurn: 2,
    movers: moves.map((_, index) => LOOKS[index % 2 === 0 ? 'white' : 'black']),
    moveHeading: 'Column',
    displayedPly: moves.length,
    error: '',
    history: true,
  };
}

export function setup(
  seats: readonly FrameSetupSeat[],
  over: Partial<FrameSetup> = {}
): FrameSetup {
  return {
    viewerNotice: null,
    takeSeat: null,
    seats,
    options: null,
    start: {
      reason: null,
      hostStarts: false,
      readiness: { ready: true, blocked: false },
      canStart: true,
    },
    ...over,
  };
}

export const RULE_OPTIONS: readonly GameOptionGroup[] = [
  {
    kind: 'count',
    id: 'rounds',
    label: () => 'Rounds',
    min: 1,
    max: 5,
    default: 3,
    read: () => 3,
    encode: (value) => `rounds:${String(value)}`,
  },
];

function columnRecord(moves: readonly number[]): readonly string[] {
  return moves.map((column) => String(column + 1));
}

export const MID_GAME_MOVES = [3, 3, 4, 2, 2, 4, 5, 1];
export const OPPONENT_TURN_MOVES = MID_GAME_MOVES.slice(0, 7);
export const MID_GAME_RECORD = columnRecord(MID_GAME_MOVES);
export const YOUR_TURN_MOVES = [3, 3, 2, 4, 4, 5, 2, 1, 6, 3];
export const YOUR_TURN_RECORD = columnRecord(YOUR_TURN_MOVES);
export const WON_MOVES = [3, 2, 3, 2, 3, 2, 3];
export const WON_LINE = [3, 10, 17, 24];
export const WON_RECORD = columnRecord(WON_MOVES);

const resolved = () => fn(() => Promise.resolve());

export function frameArgs(): GameSessionScreenViewProps {
  return {
    title: 'Connect Four',
    ruleReminder: 'Four in a row counts across, down, or diagonally.',
    goal: 'Line up four discs in a row before your opponent does.',
    phase: 'none',
    viewerSide: 'white',
    watchers: 0,
    connection: 'online',
    error: '',
    stopped: false,
    status: null,
    canCreate: true,
    quickStart: true,
    sides: ['white', 'black'],
    opponents: [
      { person: PEOPLE.jordan, plainName: 'jordan_plays', disabled: false },
      { person: PEOPLE.morgan, plainName: 'morgan', disabled: false },
    ],
    setup: null,
    table: FRAME_NO_TABLE,
    play: FRAME_NO_PLAY,
    result: null,
    next: FRAME_NO_NEXT,
    record: null,
    people: storyPeople(),
    onChoose: resolved(),
    onReady: resolved(),
    entry: { clock: true, local: true, levels: ['easy', 'medium', 'hard'] },
    onStartBots: resolved(),
    onChallenge: resolved(),
    onRandomSetup: resolved(),
    onChooseSetup: resolved(),
    onBack: fn(),
    onSeek: fn(),
    onReturnLive: fn(),
    onSelectRecord: fn(),
    onOpenHistory: fn(),
  };
}

export const FRAME_CONTROLS_EXCLUDE = [
  'board',
  'setupBoard',
  'boardState',
  'people',
  'denial',
  'setup',
  'table',
  'play',
  'result',
  'next',
  'record',
  'status',
];

export const FRAME_PLAYING: Partial<GameSessionScreenViewProps> = {
  phase: 'active',
  viewerSide: 'white',
  status: status(),
  table: {
    shape: 'strip',
    near: playSeat(AVERY, { deciding: true }),
    others: [playSeat(JORDAN)],
  },
  play: { ...FRAME_NO_PLAY, canOfferDraw: true, canResign: true },
  record: record(MID_GAME_RECORD),
};

export const FRAME_HELD: Partial<GameSessionScreenViewProps> = {
  ...FRAME_PLAYING,
  status: status({ actor: 'none' }),
  table: {
    shape: 'strip',
    near: playSeat(AVERY),
    others: [playSeat(JORDAN)],
  },
  play: { ...FRAME_NO_PLAY, heldOfferDraw: true, heldResign: true },
};

export const FRAME_OVER: Partial<GameSessionScreenViewProps> = {
  phase: 'completed',
  viewerSide: 'white',
  status: status({
    description: 'Red circle wins by four in a row.',
    actor: 'none',
  }),
  table: { shape: 'strip', near: playSeat(AVERY), others: [playSeat(JORDAN)] },
  play: FRAME_NO_PLAY,
  next: {
    plays: true,
    canCreate: true,
    reviewable: true,
    rematch: { state: 'offer', by: '', agreed: 0, total: 2 },
  },
  record: record(WON_RECORD),
  result: {
    headline: 'You won',
    note: null,
    scoreLabel: null,
    standings: STANDINGS,
  },
};

export const FRAME_SCORES: Partial<GameSessionScreenViewProps> = {
  table: {
    shape: 'strip',
    near: playSeat(AVERY, {
      deciding: true,
      stat: { label: 'Points', value: '7' },
    }),
    others: [playSeat(JORDAN, { stat: { label: 'Points', value: '12' } })],
  },
};

export const FRAME_WORDY_MOVES: Partial<GameSessionScreenViewProps> = {
  record: {
    ...record([
      'E5 miss',
      'G10 hit',
      'A1 miss',
      'G9 hit',
      'B7 miss',
      'G8 sunk',
    ]),
    moveHeading: 'Shot',
  },
};

export const FRAME_TIMED_LONG_NAMES: Partial<GameSessionScreenViewProps> = {
  people: storyPeople({ [PEOPLE.jordan]: JORDAN_LONG.plainName }),
  status: status({ minutes: 10, increment: 0 }),
  table: {
    shape: 'strip',
    near: playSeat(
      seat('white', person('avery'), 'avery', { value: '10:00', active: true }),
      { deciding: true }
    ),
    others: [
      playSeat({ ...JORDAN_LONG, clock: { value: '10:00', active: false } }),
    ],
  },
};
