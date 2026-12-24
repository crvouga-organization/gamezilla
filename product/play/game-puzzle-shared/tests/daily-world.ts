import { afterEach, beforeEach } from 'bun:test';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { GAME_PLATFORM_NAMESPACE } from '@product/game-matchmaking-shared/durable-names';
import type { DailyResultRow } from '@product/game-puzzle-daily-shared/daily-results';
import {
  bundledDocumentId,
  starterEditions,
} from '@product/game-puzzle-shared/bundled-content';
import { changePuzzleAttemptMutation } from '@product/game-puzzle-shared/change-attempt-mutation';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import { startPuzzleAttemptMutation } from '@product/game-puzzle-shared/start-attempt-mutation';
import { uniqueTables } from '@product/permissions-shared/world';
import { present } from '@platform/assert-shared/present';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import type {
  MutationCtx,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { UTC_DAY_MS } from '@platform/turn-game-shared/daily-puzzles';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import type { PuzzleContent } from '@platform/turn-game-shared/puzzle-content';
import { createPuzzleContentCatalog } from '@platform/turn-game-shared/puzzle-content-catalog';
import { PILE_GAME } from './pile-game';

const puzzle = (id: string) => ({
  id,
  title: id,
  description: '',
  difficulty: 'Easy',
  definition: '2',
  witness: ['step', 'step'],
});

export const WALK: PuzzleContent = {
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
  { id: 'walk', puzzleContent: WALK },
]);
export const EDITIONS = starterEditions('walk', WALK).revisions;
export const revisionOf = (id: string) =>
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

export function runStamped<T>(
  db: SqlClient,
  env: MutationEnv,
  change: (ctx: MutationCtx) => Promise<T>
): Promise<T> {
  return db.transaction((tx) =>
    change({ tx: wrapMutationDb(tx, env).tx, env })
  );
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
    await runStamped(db, envAt(now, args.actor), (ctx) =>
      changePuzzleAttemptMutation(CATALOG).run(ctx, {
        attemptId: args.attempt,
        parentId: `${args.attempt}-${index}`,
        positionId: `${args.attempt}-${index + 1}`,
        command: { kind: 'play', ...step },
      })
    );
  }
}

async function solve(db: SqlClient, args: Solve): Promise<void> {
  await runStamped(db, envAt(args.from, args.actor), (ctx) =>
    startPuzzleAttemptMutation(CATALOG).run(ctx, {
      attemptId: args.attempt,
      positionId: `${args.attempt}-0`,
      revisionId: revisionOf(args.puzzle),
      packRevisionId: revisionOf('pack'),
    })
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

const importTable = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_puzzle_load',
  columns: { cursor: 'text', status: 'text', requested_by: 'text' },
});

async function openSqlite(): Promise<SqlClient> {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables(
      uniqueTables([...PUZZLE_TABLES, ...BILLING_TABLES, importTable])
    )
  );
  return db;
}

export function dailyWorld() {
  let opened: SqlClient | undefined;
  beforeEach(async () => {
    opened = await openSqlite();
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
