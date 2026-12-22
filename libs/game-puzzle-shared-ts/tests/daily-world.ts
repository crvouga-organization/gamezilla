import { afterEach, beforeEach } from 'bun:test';
import { BILLING_TABLES } from '@libs/billing-shared-ts/tables';
import type { DailyResultRow } from '@libs/game-puzzle-daily-shared-ts/daily-results';
import {
  bundledDocumentId,
  starterEditions,
} from '@libs/game-puzzle-shared-ts/bundled-content';
import { changePuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/change-attempt-mutation';
import { PUZZLE_TABLES } from '@libs/game-puzzle-shared-ts/puzzle-tables';
import { startPuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/start-attempt-mutation';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationEnv } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { UTC_DAY_MS } from '@pkgs/turn-game-shared-ts/daily-puzzles';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { createPuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import { PILE_GAME } from './pile-game';

const puzzle = (id: string) => ({
  id,
  title: id,
  description: '',
  difficulty: 'Easy',
  definition: '2',
  witness: ['step', 'step'],
});

const walk: PuzzleContent = {
  rulesVersion: 1,
  history: 'snapshots',
  daily: [{ firstNumber: 1, puzzleIds: ['one', 'two', 'three'] }],
  starterPacks: [
    {
      id: 'pack',
      title: 'Pack',
      description: '',
      puzzles: [puzzle('one'), puzzle('two'), puzzle('three'), puzzle('none')],
    },
  ],
  rules: {
    validateDefinition: () => ({ valid: true }),
    initial: () => ({ accepted: true, state: '0/0' }),
    validateState: () => ({ valid: true }),
    apply: (_definition, state, action) => {
      const [place = 0, moves = 0] = state.split('/').map(Number);
      return {
        accepted: true,
        state: `${action === 'back' ? place - 1 : place + 1}/${moves + 1}`,
      };
    },
    complete: (definition, state) => state.split('/')[0] === definition,
  },
  moveTarget: (definition, state) => ({
    moves: Number(state.split('/')[1]),
    optimalMoves: Number(definition),
  }),
};
export const CATALOG = createPuzzleContentCatalog([
  { id: 'walk', puzzleContent: walk },
]);
const EDITIONS = starterEditions('walk', walk).revisions;
const revisionOf = (id: string) =>
  present(
    EDITIONS.find((row) => row.document_id === bundledDocumentId('walk', id)),
    id
  ).id;

export const time = (day: number, clock: string) =>
  Date.parse(
    `${new Date(day * UTC_DAY_MS).toISOString().slice(0, 10)}T${clock}Z`
  );
const TURN_GAMES = createTurnGames([
  {
    rules: PILE_GAME.rules,
    capabilities: {
      puzzles: {
        ...PILE_GAME.puzzles,
        daily: [{ firstNumber: 1, puzzleIds: ['pile/win', 'pile/next'] }],
      },
    },
  },
]);

export function envAt(now: number, actorId = 'alice'): MutationEnv {
  return {
    actorId,
    accountId: actorId,
    deviceId: 'phone',
    isAnon: false,
    now: () => new Date(now),
    createId: () => 'unused',
    turnGames: TURN_GAMES,
  };
}

type Solve = {
  readonly attempt: string;
  readonly puzzle: string;
  readonly from: number;
  readonly steps: readonly { action: string; hint?: true }[];
  readonly everyMs?: number;
  readonly actor?: string;
};

async function play(db: SqlClient, args: Solve): Promise<void> {
  let now = args.from;
  for (const [index, step] of args.steps.entries()) {
    now += args.everyMs ?? 1000;
    await changePuzzleAttemptMutation(CATALOG).run(
      { tx: db, env: envAt(now, args.actor) },
      {
        attemptId: args.attempt,
        parentId: `${args.attempt}-${index}`,
        positionId: `${args.attempt}-${index + 1}`,
        command: { kind: 'play', ...step },
      }
    );
  }
}

async function solve(db: SqlClient, args: Solve): Promise<void> {
  await startPuzzleAttemptMutation(CATALOG).run(
    { tx: db, env: envAt(args.from, args.actor) },
    {
      attemptId: args.attempt,
      positionId: `${args.attempt}-0`,
      revisionId: revisionOf(args.puzzle),
      packRevisionId: revisionOf('pack'),
    }
  );
  await play(db, args);
}

export const PERFECT = [{ action: 'step' }, { action: 'step' }];
export const DETOUR = [
  { action: 'back' },
  { action: 'step' },
  { action: 'step' },
  { action: 'step' },
];

export function dailyWorld() {
  let opened: SqlClient | undefined;
  beforeEach(async () => {
    opened = await openConformanceDb([...PUZZLE_TABLES, ...BILLING_TABLES]);
  });
  afterEach(() => opened?.disconnect());
  const db = () => present(opened, 'the open database');
  return {
    db,
    solve: (args: Solve) => solve(db(), args),
    results: (owner = 'alice') =>
      db().query(
        sql<DailyResultRow>`SELECT * FROM puzzle_content_daily_results WHERE owner_id = ${owner} ORDER BY day`
      ),
  };
}
