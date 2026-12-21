import { ClipboardProvider } from '@pkgs/device-client-ts/solid';
import { CellGridBoard } from '@pkgs/game-board-ui-client-ts/cell-grid-board';
import { games } from '@pkgs/game-ui-client-ts/testing/examples/game-ids';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { TurnGamesProvider } from '@pkgs/turn-game-client-ts/turn-games-context';
import type {
  MoveGrade,
  MoveVerdict,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type { GameBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { RecordedMove } from '@pkgs/turn-game-shared-ts/game-rules';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { createHarnessIds } from '@pkgs/uuid-shared-ts/seeded-create-id';
import type { JSX } from '@solidjs/web';
import { createSignal, untrack } from 'solid-js';
import { notebookKey, type SavedVariation } from './analysis-notebook';
import type { AnalysisSource } from './companion-analysis';
import type { CompanionReview } from './companion-review-view';
import { ConnectFourStoryBoard } from './connect-four-story-board.example';
import {
  CONNECT_FOUR_BOTS,
  CONNECT_FOUR_GAMES,
  CONNECT_FOUR_PRESENTATION,
  CONNECT_FOUR_RULES,
  connectFourAfter,
  connectFourMoves,
} from './connect-four-story-game.example';
import { PEOPLE } from './game-frame-story.example';
import {
  createHistoryControls,
  GameHistoryScreenView,
} from './game-history-screen-view';
import {
  type GameReplayPlayer,
  GameReplayScreenView,
} from './game-replay-screen-view';
import { PracticeButton } from './history-practice';
import type { GameHistoryRecord } from './use-game-records';

const DAY = 86_400_000;
const NOW = 1_700_000_000_000;
const OWNER = PEOPLE.avery;

/** Red wins along the bottom row; before move 3 only two discs are down. */
export const REVIEWED_COLUMNS = [3, 2, 4, 2, 5, 2, 6];
const GAME_ID = 'reviewed-game';

function gameRecord(
  id: string,
  columns: readonly number[],
  daysAgo: number
): GameHistoryRecord {
  return {
    id,
    position: connectFourAfter(columns),
    participants: [
      { side: 'white', person: OWNER, bot: false, local: false },
      { side: 'black', person: PEOPLE.jordan, bot: false, local: false },
    ],
    result: 'won',
    winners: ['white'],
    reason: 'white wins by four in a row',
    moves: connectFourMoves(columns),
    setup: null,
    hand: null,
    endedAt: new Date(NOW - daysAgo * DAY).toISOString(),
    matched: true,
  };
}

export const PRACTICE_RECORDS: readonly GameHistoryRecord[] = [
  gameRecord(GAME_ID, REVIEWED_COLUMNS, 4),
  gameRecord('older-game', [4, 2, 3, 2, 5, 1, 6], 9),
];

/** Lines saved from the reviewed game's third move. */
export function savedLine(
  actions: readonly string[],
  over: Partial<SavedVariation> = {}
): SavedVariation {
  return {
    index: 2,
    before: connectFourAfter(REVIEWED_COLUMNS.slice(0, 2)),
    actions,
    ...over,
  };
}

export const DUE = {
  due: NOW - DAY,
  last: NOW - 4 * DAY,
  streak: 1,
  misses: 2,
} as const;
export const DUE_LATER = {
  due: NOW + 3 * DAY,
  last: NOW - DAY,
  streak: 2,
  misses: 0,
} as const;

export type NotebookStorage =
  | 'ready'
  /** Nothing can be read from this device. */
  | 'unreadable'
  /** Reading works and saving does not. */
  | 'read-only'
  /** The device never answers. */
  | 'waiting'
  /** The device answers once and then stops answering. */
  | 'waiting-after-list';

type Notebooks = Readonly<Record<string, readonly SavedVariation[]>>;

function never<T>(): Promise<T> {
  return new Promise(() => undefined);
}

/** This device's notebooks, keyed by the record each belongs to. */
function storyKv(notebooks: Notebooks, storage: NotebookStorage): Kv {
  const memory = new KvImplInMemory();
  for (const [record, entries] of Object.entries(notebooks)) {
    const scope = JSON.stringify([OWNER, record]);
    void memory.put(notebookKey(scope), {
      [asKeyword('game.analysis/variations')]: { [scope]: [...entries] },
    });
  }
  let reads = 0;
  return {
    get: async (key) => {
      reads += 1;
      if (storage === 'unreadable') throw new Error('Storage is unavailable');
      if (storage === 'waiting') return never();
      if (storage === 'waiting-after-list' && reads > 1) return never();
      return memory.get(key);
    },
    put: (key, value) => memory.put(key, value),
    zap: (key) => memory.zap(key),
    tx: async (edit) => {
      if (storage === 'read-only') throw new Error('Storage is full');
      return memory.tx(edit);
    },
  };
}

function StoryDevice(props: {
  readonly kv: Kv;
  readonly children: JSX.Element;
}): JSX.Element {
  const ids = createHarnessIds('companion-analysis-story');
  return (
    <IdProvider createId={ids.createId} random={ids.random}>
      <ClipboardProvider value={{ writeText: async () => undefined }}>
        <KvProvider value={props.kv}>{props.children}</KvProvider>
      </ClipboardProvider>
    </IdProvider>
  );
}

const GRADES: readonly MoveGrade[] = [
  'best',
  'good',
  'inaccuracy',
  'mistake',
  'great',
  'blunder',
  'best',
];

function verdicts(moves: readonly RecordedMove[]): readonly MoveVerdict[] {
  return moves.map((move, index) => {
    const grade = GRADES[index] ?? 'good';
    return {
      ply: index + 1,
      side: index % 2 === 0 ? 'white' : 'black',
      label: move.label,
      grade,
      message:
        index === 2
          ? 'That builds along the bottom, and it can still be stopped.'
          : `${move.label} keeps the game going.`,
      mood: index === 2 ? 'kind' : 'calm',
      firstSeatShare: 0.5 + index * 0.06,
      score: `+${index}`,
      accuracy: 96 - index * 6,
      better:
        index === 2
          ? {
              action: '5',
              label: 'Column 6',
              reason: 'It leaves two open ends along the bottom.',
            }
          : null,
      remarks: [],
    };
  });
}

const PLAYERS: readonly GameReplayPlayer[] = [
  {
    person: PEOPLE.avery,
    plainName: 'avery',
    bot: false,
    local: false,
    sideLabel: 'Red circle',
    participant: { gameId: games.connectFour, side: 'white' },
    winner: true,
    you: true,
  },
  {
    person: PEOPLE.jordan,
    plainName: 'jordan_plays',
    bot: false,
    local: false,
    sideLabel: 'Yellow diamond',
    participant: { gameId: games.connectFour, side: 'black' },
    winner: false,
    you: false,
  },
];

export type AnalysisStoryArgs = {
  readonly ply: number;
  readonly report: boolean;
  /** How many moves the companion has read. */
  readonly read: number;
  readonly failed: boolean;
  readonly entries: readonly SavedVariation[];
  readonly storage: NotebookStorage;
  /** The computer can answer in this position. */
  readonly replies: boolean;
  readonly onRetry: () => void;
};

function analysisSource(args: AnalysisStoryArgs): AnalysisSource {
  return {
    notebook: { owner: OWNER, record: GAME_ID },
    bots: args.replies
      ? CONNECT_FOUR_BOTS
      : { ...CONNECT_FOUR_BOTS, choose: () => null },
    moves: connectFourMoves(REVIEWED_COLUMNS),
    viewer: 'white',
    rules: CONNECT_FOUR_RULES,
    game: CONNECT_FOUR_PRESENTATION,
    suggest: () => null,
  };
}

function ReviewedGame(props: {
  readonly args: AnalysisStoryArgs;
  readonly source: AnalysisSource;
  readonly board: (ply: number) => JSX.Element;
}): JSX.Element {
  const args = untrack(() => props.args);
  const source = untrack(() => props.source);
  const { moves } = source;
  const [ply, setPly] = createSignal(args.ply);
  const [pointed, point] = createSignal<MoveVerdict | null>(null);
  const read = verdicts(moves).slice(0, args.read);
  const review = (): CompanionReview => {
    const better = pointed()?.better;
    return {
      id: GAME_ID,
      total: moves.length,
      verdicts: read,
      summary: {
        message: 'You took the bottom row early and never let it go.',
        mood: 'pleased',
      },
      sides: [
        { side: 'white', name: 'You', you: true },
        { side: 'black', name: 'jordan_plays', you: false },
      ],
      pointed: better
        ? { ply: ply(), label: better.label, reason: better.reason }
        : null,
      onPoint: (verdict) => {
        point(verdict);
        if (verdict !== null) setPly(verdict.ply - 1);
      },
      analysis: source,
      ...(args.failed ? { retry: args.onRetry } : {}),
    };
  };
  return (
    <GameReplayScreenView
      players={PLAYERS}
      outcome="won"
      endedAt={new Date(NOW - 4 * DAY).toISOString()}
      ply={ply()}
      moves={moves.map((move, index) => ({
        label: move.label,
        sideLabel: index % 2 === 0 ? 'Red circle' : 'Yellow diamond',
        participant: {
          gameId: games.connectFour,
          side: index % 2 === 0 ? 'white' : 'black',
        },
      }))}
      moveHeading=""
      position={`fixture:${String(ply())}`}
      review={review()}
      reportOpen={args.report}
      onSeek={(next) => {
        point(null);
        setPly(next);
      }}
      onBack={() => undefined}
      board={props.board(ply())}
    />
  );
}

/** A finished Connect Four game with the companion's review beside it. */
export function AnalysisStory(props: {
  readonly args: AnalysisStoryArgs;
}): JSX.Element {
  const args = untrack(() => props.args);
  return (
    <StoryDevice kv={storyKv({ [GAME_ID]: args.entries }, args.storage)}>
      <ReviewedGame
        args={args}
        source={analysisSource(args)}
        board={(ply) => (
          <ConnectFourStoryBoard moves={REVIEWED_COLUMNS.slice(0, ply)} />
        )}
      />
    </StoryDevice>
  );
}

const GRID = ['A', 'B', 'C', 'D', 'E'];
const SQUARES = GRID.flatMap((row) => GRID.map((_, at) => `${row}${at + 1}`));
const GRID_START = 'grid:';

function placed(position: string): readonly string[] {
  return position.slice(GRID_START.length).split(',').filter(Boolean);
}

function GridBoard(props: GameBoardProps): JSX.Element {
  return (
    <CellGridBoard
      label="Five by five"
      testId={props.testId}
      columnLabels={GRID.map((_, at) => String(at + 1))}
      rowLabels={GRID}
      cells={SQUARES.map((square) => {
        const turn = placed(props.position).indexOf(square);
        const mark = turn < 0 ? 'empty' : turn % 2 === 0 ? 'cross' : 'nought';
        return {
          id: square,
          glyph: { empty: '', cross: '✕', nought: '○' }[mark],
          tone: turn < 0 ? 'open' : 'occupied',
          enabled: props.interactive && turn < 0,
          label: `${square}: ${mark}`,
        };
      })}
      onActivate={(square) => props.onAction(square)}
    />
  );
}

function gridMoves(squares: readonly string[]): readonly RecordedMove[] {
  return squares.map((square, index) => ({
    action: square,
    label: square,
    before: GRID_START + squares.slice(0, index).join(','),
    after: GRID_START + squares.slice(0, index + 1).join(','),
  }));
}

/** A game on a wide board, where a turn has dozens of legal moves. */
const GRID_SOURCE: AnalysisSource = {
  moves: gridMoves(['C3', 'C2', 'B2', 'D4', 'B4', 'B3', 'D2']),
  viewer: 'white',
  suggest: () => null,
  rules: {
    initial: () => GRID_START,
    legal: (position) =>
      SQUARES.filter((square) => !placed(position).includes(square)),
    play: (position, action) => {
      const squares = placed(position);
      if (!SQUARES.includes(action) || squares.includes(action)) return null;
      const next = [...squares, action];
      return {
        position: GRID_START + next.join(','),
        history: '',
        turn: next.length % 2 === 0 ? 'white' : 'black',
        label: action,
        winner: null,
        reason: null,
      };
    },
  },
  game: {
    Board: GridBoard,
    canFlip: false,
    endingDescription: () => undefined,
    sideLabel: (side) => (side === 'white' ? 'Crosses' : 'Noughts'),
  },
};

export function WideBoardAnalysisStory(props: {
  readonly args: AnalysisStoryArgs;
}): JSX.Element {
  const args = untrack(() => props.args);
  return (
    <StoryDevice kv={storyKv({}, args.storage)}>
      <ReviewedGame
        args={args}
        source={GRID_SOURCE}
        board={(ply) => (
          <GridBoard
            position={
              ply === 0 ? GRID_START : (GRID_SOURCE.moves[ply - 1]?.after ?? '')
            }
            orientation="white"
            interactive={false}
            syncKey={0}
            onAction={() => undefined}
            testId="game-history-board"
            setup={null}
            hand={null}
            committed={[]}
            commitment={null}
            replay
          />
        )}
      />
    </StoryDevice>
  );
}

export type PracticeStoryArgs = {
  /** The lines saved from each game, newest game first. */
  readonly entries: readonly (readonly SavedVariation[])[];
  readonly storage: NotebookStorage;
};

/** The history of a game whose saved lines can be practiced. */
export function PracticeStory(props: {
  readonly args: PracticeStoryArgs;
}): JSX.Element {
  const args = untrack(() => props.args);
  const records = PRACTICE_RECORDS.slice(0, Math.max(1, args.entries.length));
  const kv = storyKv(
    Object.fromEntries(
      records.map((record, index) => [
        JSON.stringify([games.connectFour, record.id]),
        args.entries[index] ?? [],
      ])
    ),
    args.storage
  );
  const controls = createHistoryControls();
  return (
    <StoryDevice kv={kv}>
      <TurnGamesProvider
        rules={CONNECT_FOUR_GAMES}
        presentations={[CONNECT_FOUR_PRESENTATION]}
      >
        <GameHistoryScreenView
          controls={controls}
          loading={false}
          statistics={{ wins: records.length, losses: 0, draws: 0 }}
          records={records.map((record) => ({
            id: record.id,
            players: [
              {
                person: PEOPLE.jordan,
                plainName: 'jordan_plays',
                bot: false,
                local: false,
              },
            ],
            outcome: 'won',
            label: 'By four in a row',
            endedAt: record.endedAt,
          }))}
          practice={
            <PracticeButton
              scope={() => ({
                owner: OWNER,
                gameId: games.connectFour,
                kv,
                records,
              })}
            />
          }
          onSelect={() => undefined}
        />
      </TurnGamesProvider>
    </StoryDevice>
  );
}
