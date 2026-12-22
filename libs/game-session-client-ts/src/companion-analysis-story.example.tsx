import { ClipboardProvider } from '@pkgs/device-client-ts/solid';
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
import type { RecordedMove } from '@pkgs/turn-game-shared-ts/game-rules';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { createHarnessIds } from '@pkgs/uuid-shared-ts/seeded-create-id';
import type { JSX } from '@solidjs/web';
import { createSignal, snapshot, untrack } from 'solid-js';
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
  type GameReplayMove,
  type GameReplayPlayer,
  GameReplayScreenView,
} from './game-replay-screen-view';
import { PracticeButton } from './history-practice';
import type { GameHistoryRecord } from './use-game-records';
import { WIDE_BOARD_GAME, WideBoardAfter } from './wide-board-story.example';

const DAY = 86_400_000;
const NOW = 1_700_000_000_000;
const OWNER = PEOPLE.avery;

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
  | 'unreadable'
  | 'read-only'
  | 'waiting'
  | 'waiting-after-list';

type Notebooks = Readonly<Record<string, readonly SavedVariation[]>>;

function never<T>(): Promise<T> {
  return new Promise(() => undefined);
}

const NOTEBOOKS = 'game.analysis/lines-';

function storyKv(notebooks: Notebooks, storage: NotebookStorage): Kv {
  const memory = new KvImplInMemory();
  for (const [record, entries] of Object.entries(notebooks)) {
    const scope = JSON.stringify([OWNER, record]);
    void memory.put(notebookKey(scope), {
      [asKeyword('game.analysis/variations')]: {
        [scope]: snapshot([...entries]),
      },
    });
  }
  let reads = 0;
  return {
    get: async (key) => {
      if (!key.startsWith(NOTEBOOKS)) return memory.get(key);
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

export function botGameReview(columns: readonly number[]): CompanionReview {
  return {
    id: 'reviewed-bot-game',
    total: columns.length,
    verdicts: verdicts(connectFourMoves(columns)),
    summary: {
      message: 'You held the middle column and never let it go.',
      mood: 'pleased',
    },
    sides: [
      { side: 'white', name: 'You', you: true },
      { side: 'black', name: 'Bot (medium)', you: false },
    ],
    pointed: null,
    onPoint: () => undefined,
  };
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
  readonly read: number;
  readonly failed: boolean;
  readonly entries: readonly SavedVariation[];
  readonly storage: NotebookStorage;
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

function replayMoves(
  moves: readonly RecordedMove[]
): readonly GameReplayMove[] {
  return moves.map((move, index) => ({
    label: move.label,
    sideLabel: index % 2 === 0 ? 'Red circle' : 'Yellow diamond',
    participant: {
      gameId: games.connectFour,
      side: index % 2 === 0 ? 'white' : 'black',
    },
  }));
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
      moves={replayMoves(moves)}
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

export function WideBoardAnalysisStory(props: {
  readonly args: AnalysisStoryArgs;
  readonly game?: AnalysisSource | undefined;
}): JSX.Element {
  const args = untrack(() => props.args);
  const game = untrack(() => props.game);
  const source =
    game === undefined
      ? WIDE_BOARD_GAME
      : { ...game, notebook: { owner: OWNER, record: GAME_ID } };
  return (
    <StoryDevice kv={storyKv({ [GAME_ID]: args.entries }, args.storage)}>
      <ReviewedGame
        args={args}
        source={source}
        board={(ply) => <WideBoardAfter ply={ply} game={source} />}
      />
    </StoryDevice>
  );
}

export type PracticeStoryArgs = {
  readonly entries: readonly (readonly SavedVariation[])[];
  readonly storage: NotebookStorage;
};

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
