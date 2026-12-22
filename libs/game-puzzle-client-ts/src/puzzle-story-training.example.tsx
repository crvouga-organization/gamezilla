import { DEFAULT_PUZZLE_FEED_CONFIG } from '@libs/game-puzzle-shared-ts/feed-config';
import {
  PUZZLE_PLAY_STATUS,
  PuzzlePlayAttr,
} from '@libs/game-puzzle-shared-ts/play-attr';
import { setupPuzzle } from '@libs/game-puzzle-shared-ts/puzzle-setup';
import { GameScreenProvider } from '@libs/spaces-client-ts/use-game-screen';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { TurnGamesProvider } from '@pkgs/turn-game-client-ts/turn-games-context';
import {
  boardOnly,
  fixedPlayers,
  standardSeats,
} from '@pkgs/turn-game-shared-ts/game-frame';
import type { GamePresentation } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { PuzzlesCapability } from '@pkgs/turn-game-shared-ts/game-puzzles';
import {
  createTurnGames,
  type GameRules,
  type GameSide,
} from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
import { onCleanup, untrack } from 'solid-js';
import { waitFor } from 'storybook/test';
import {
  DAY_MS,
  STORY_ME,
  STORY_NOW,
  type StoryTables,
} from './content-story-engine.example';
import { StoryDevice, StoryToday } from './content-story-game.example';
import { StorySpace, spaceTables } from './content-story-space.example';
import type { GamePuzzlesClient, PuzzleBoardProps } from './puzzle-client';
import { PuzzleFeedContext } from './puzzle-feed-context';
import { PuzzleGameProvider } from './puzzle-game-context';
import {
  STORY_LINE,
  STORY_PLIES,
  StoryPuzzleBoard,
} from './puzzle-screen-story.example';
import type { SprintMode, SprintPuzzle } from './puzzle-sprint';
import { missedReferences } from './sprint-misses';
import type { SprintRun } from './use-sprint-history';

const GAME = 'story-puzzles';
const NAMESPACE = 'story-puzzles/';
const SETUP = STORY_PLIES[0]?.before ?? '';

type Move = { readonly label: string; readonly to: string };

const MOVES: Readonly<Record<string, Readonly<Record<string, Move>>>> = {
  [SETUP]: { g7g6: { label: 'g6', to: STORY_LINE.start } },
  [STORY_LINE.start]: {
    f3e5: { label: 'Nxe5', to: STORY_LINE.afterNxe5 },
    c3d5: { label: 'Nd5', to: STORY_LINE.wrong },
  },
  [STORY_LINE.afterNxe5]: { g4d1: { label: 'Bxd1', to: STORY_LINE.afterBxd1 } },
  [STORY_LINE.afterBxd1]: {
    c4f7: { label: 'Bxf7+', to: STORY_LINE.afterBxf7 },
    e1d1: {
      label: 'Kxd1',
      to: 'rn1qkbnr/ppp2p1p/3p2p1/4N3/2B1P3/2N5/PPPP1PPP/R1BK3R b kq - 0 6',
    },
  },
  [STORY_LINE.afterBxf7]: { e8e7: { label: 'Ke7', to: STORY_LINE.afterKe7 } },
  [STORY_LINE.afterKe7]: {
    c3d5: { label: 'Nd5#', to: STORY_LINE.mate },
    e1d1: {
      label: 'Kxd1',
      to: 'rn1q1bnr/ppp1kB1p/3p2p1/4N3/4P3/2N5/PPPP1PPP/R1BK3R b - - 0 7',
    },
  },
};

const sideToMove = (position: string): GameSide =>
  position.split(' ')[1] === 'b' ? 'black' : 'white';

const rules: GameRules = {
  id: GAME,
  recognizes: (position) => position in MOVES || position === STORY_LINE.mate,
  initial: () => SETUP,
  play: (position, action) => {
    const move = MOVES[position]?.[action];
    if (move === undefined) return null;
    return {
      position: move.to,
      history: '',
      turn: sideToMove(move.to),
      label: move.label,
      winner: move.to === STORY_LINE.mate ? 'white' : null,
      reason: null,
    };
  },
  replay: () => SETUP,
  legal: (position) => Object.keys(MOVES[position] ?? {}),
  canWin: () => true,
  moves: () => [],
};

const puzzles: PuzzlesCapability = {
  namespace: NAMESPACE,
  content: { validate: () => ({ ok: true }) },
  marks: (_position, action) => ({
    from: action.slice(0, 2),
    to: action.slice(2, 4),
  }),
  isCell: (cell) => /^[a-h][1-8]$/.test(cell),
  daily: [
    {
      firstNumber: 1,
      puzzleIds: [
        `${NAMESPACE}trap`,
        `${NAMESPACE}last-move`,
        `${NAMESPACE}net`,
      ],
    },
  ],
  source: {
    key: 'story-puzzles',
    name: 'story puzzles',
    acceptsHeader: () => true,
    read: () => null,
  },
};

const GAMES = createTurnGames([{ rules, capabilities: { puzzles } }]);

const PRESENTATION: GamePresentation<JSX.Element> = {
  id: GAME,
  name: () => 'Chess',
  canFlip: false,
  Board: () => null,
  sideLabel: (side) => (side === 'white' ? 'White' : 'Black'),
  endingLabel: () => '',
  endingDescription: () => undefined,
  cues: 'board-owned',
  frame: {
    players: fixedPlayers(2),
    drawOffers: false,
    seats: standardSeats(),
    options: [],
    turnStatus: () => null,
    result: () => ({ scoreLabel: null, standings: [] }),
    createBoard: boardOnly(() => null),
  },
};

function StoryMoveBoard(
  props: Pick<PuzzleBoardProps, 'position' | 'testId' | 'marks'>
): JSX.Element {
  return (
    <StoryPuzzleBoard
      position={props.position}
      testId={props.testId}
      marks={props.marks}
    />
  );
}

export function createStorySolver() {
  const shown = new Set<PuzzleBoardProps>();
  const ready = (action: string) =>
    untrack(() =>
      [...shown].find(
        (board) =>
          board.interactive && rules.legal(board.position).includes(action)
      )
    );
  return {
    Board: (props: PuzzleBoardProps): JSX.Element => {
      shown.add(props);
      onCleanup(() => shown.delete(props));
      return (
        <StoryMoveBoard
          position={props.position}
          testId={props.testId}
          marks={props.marks}
        />
      );
    },
    play: async (action: string): Promise<void> => {
      const board = await waitFor(
        () => {
          const open = ready(action);
          if (!open) throw new Error(`${action} is not on the board`);
          return open;
        },
        { timeout: 5000 }
      );
      board.onAction(action);
    },
  };
}

const THEMES: Readonly<Record<string, string>> = {
  mate: 'Checkmate',
  sacrifice: 'Sacrifice',
};

const CLIENT: GamePuzzlesClient = {
  supportsMoveBrowsing: true,
  Board: StoryMoveBoard,
  themes: {
    choices: Object.keys(THEMES),
    practice: Object.keys(THEMES),
    label: (theme) => THEMES[theme] ?? theme,
  },
};

const puzzleRow = (
  id: string,
  fen: string,
  moves: string,
  themes: string[]
) => ({
  id: `${NAMESPACE}${id}`,
  fen,
  moves,
  themes: JSON.stringify(themes),
  popularity: 90,
  nb_plays: 1200,
  rating: 1480,
  rating_deviation: 70,
  deleted_at: null,
});

export const STORY_PUZZLES = [
  puzzleRow('trap', SETUP, 'g7g6 f3e5 g4d1 c4f7 e8e7 c3d5', [
    'mate',
    'sacrifice',
  ]),
  puzzleRow('net', STORY_LINE.afterNxe5, 'g4d1 c4f7 e8e7 c3d5', [
    'mate',
    'sacrifice',
  ]),
  puzzleRow('last-move', STORY_LINE.afterBxf7, 'e8e7 c3d5', ['mate']),
] as const;

const [TRAP] = STORY_PUZZLES;
const FRIEND = '0e000000-0000-4000-8000-00000000000e';

export const STORY_HOST_SOLVING = {
  ...PuzzlePlayAttr.puzzleId(TRAP.id),
  ...PuzzlePlayAttr.driverIdentity('0d000000-0000-4000-8000-00000000000d'),
  ...PuzzlePlayAttr.startedAtMs(STORY_NOW - 12_000),
  ...PuzzlePlayAttr.position(TRAP.fen),
  ...PuzzlePlayAttr.line(TRAP.moves),
  ...PuzzlePlayAttr.status(PUZZLE_PLAY_STATUS.solving),
  ...PuzzlePlayAttr.solveIdx(1),
  ...PuzzlePlayAttr.furthestSolveIdx(1),
  ...PuzzlePlayAttr.displayPosition(STORY_LINE.start),
  ...PuzzlePlayAttr.solverSide('white'),
  ...PuzzlePlayAttr.recommendations({
    [STORY_ME]: { from: 'f3', to: 'e5', seq: 1 },
    [FRIEND]: { from: 'c3', to: 'd5', seq: 2 },
  }),
};

const PEOPLE = [
  { id: STORY_ME, username: 'ada' },
  { id: FRIEND, username: 'grace' },
] as const;

export type StoryPuzzleRow = (typeof STORY_PUZZLES)[number];

export function trainingTables(
  played: readonly StoryPuzzleRow[] = STORY_PUZZLES
): StoryTables {
  return {
    profile: (values) => PEOPLE.filter((person) => values.includes(person.id)),
    chess_puzzles: (values) => {
      const asked = STORY_PUZZLES.filter((row) => values.includes(row.id));
      return asked.length > 0 ? asked : STORY_PUZZLES;
    },
    chess_puzzle_rating_events: () =>
      played.map((row, index) => ({
        ...row,
        puzzle_id: row.id,
        owner_id: STORY_ME,
        puzzle_rating: row.rating,
        outcome: index === 0 ? 'failed' : 'solved',
        score_permille: index === 0 ? 0 : 1000,
        rating_before: 1500,
        rating_after: index === 0 ? 1488 : 1512,
        rating_deviation_before: 80,
        rating_deviation_after: 78,
        at: new Date(STORY_NOW - (index + 2) * DAY_MS).toISOString(),
      })),
  };
}

function sprintPuzzle(row: StoryPuzzleRow): SprintPuzzle {
  const line = row.moves.split(' ');
  const setup = setupPuzzle({ rules, puzzles }, row.fen, line);
  if (setup.kind !== 'ready') throw new Error(`${row.id}: unreadable puzzle`);
  return {
    id: row.id,
    start: row.fen,
    position: setup.displayPosition,
    line,
    idx: setup.solveIdx,
    solverSide: setup.solverSide,
  };
}

type StoredRun = Omit<SprintRun, 'owner' | 'game' | 'misses' | 'at'> & {
  readonly hoursAgo: number;
  readonly missed?: readonly StoryPuzzleRow[];
};

const runsCodec = jsonKvCodec(
  asKeyword('puzzles.training/runs'),
  (rows): rows is unknown[] => Array.isArray(rows)
);
const scoresCodec = jsonKvCodec(
  asKeyword('puzzles.training/sprint-scores'),
  (rows): rows is unknown[] => Array.isArray(rows)
);

const HISTORY = {
  timed: asKeyword('puzzles.training/sprint-history-v1'),
  survival: asKeyword('puzzles.training/survival-history-v1'),
};
const BEST = {
  timed: asKeyword('puzzles.training/sprint-v1'),
  survival: asKeyword('puzzles.training/survival-v1'),
};

export function trainingKv(
  mode: SprintMode,
  runs: readonly StoredRun[],
  best: number
): Kv {
  const kv = new KvImplInMemory();
  const mine = { owner: STORY_ME, game: GAME };
  void kv.put(
    HISTORY[mode],
    runsCodec.encode(
      runs.map(({ hoursAgo, missed = [], ...run }) => ({
        ...run,
        ...mine,
        at: STORY_NOW - hoursAgo * 3_600_000,
        misses: missedReferences(missed.map(sprintPuzzle)),
      }))
    )
  );
  void kv.put(BEST[mode], scoresCodec.encode([{ ...mine, solved: best }]));
  return kv;
}

const isTraining = (key: string) => key.startsWith('puzzles.training/');

export function brokenKv(): Kv {
  const kv = new KvImplInMemory();
  const fail = () => Promise.reject(new Error('Storage unavailable'));
  return {
    get: (key) => (isTraining(key) ? fail() : kv.get(key)),
    put: (key, value) => (isTraining(key) ? fail() : kv.put(key, value)),
    zap: (key) => (isTraining(key) ? fail() : kv.zap(key)),
    tx: fail,
  };
}

export function StoryPuzzleTraining(props: {
  readonly tables?: StoryTables | undefined;
  readonly kv?: (() => Kv) | undefined;
  readonly role?: 'host' | 'guest' | undefined;
  readonly client?: Partial<GamePuzzlesClient> | undefined;
  readonly state?: Parameters<typeof StorySpace>[0]['state'];
  readonly children: () => JSX.Element;
}): JSX.Element {
  const options = untrack(() => ({
    tables: { ...spaceTables(props.role ?? 'host'), ...props.tables },
    client: { ...CLIENT, ...props.client },
    kv: props.kv?.(),
  }));
  return (
    <StoryToday>
      <StoryDevice tables={options.tables} kv={options.kv}>
        <TurnGamesProvider rules={GAMES} presentations={[PRESENTATION]}>
          <PuzzleGameProvider gameId={GAME} client={options.client}>
            <PuzzleFeedContext.Provider
              value={{
                config: () => DEFAULT_PUZZLE_FEED_CONFIG,
                setConfig: () => undefined,
                poolReady: () => true,
                configReady: () => true,
              }}
            >
              <StorySpace state={props.state}>
                <GameScreenProvider game={GAME}>
                  {props.children()}
                </GameScreenProvider>
              </StorySpace>
            </PuzzleFeedContext.Provider>
          </PuzzleGameProvider>
        </TurnGamesProvider>
      </StoryDevice>
    </StoryToday>
  );
}
