import { afterEach, beforeEach } from 'bun:test';
import { BILLING_TABLES } from '@libs/billing-shared-ts/tables';
import { GAME_PLATFORM_NAMESPACE } from '@libs/game-matchmaking-shared-ts/durable-names';
import type { DailyResultRow } from '@libs/game-puzzle-daily-shared-ts/daily-results';
import {
  bundledDocumentId,
  starterEditions,
} from '@libs/game-puzzle-shared-ts/bundled-content';
import { changePuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/change-attempt-mutation';
import { PUZZLE_TABLES } from '@libs/game-puzzle-shared-ts/puzzle-tables';
import { startPuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/start-attempt-mutation';
import { uniqueTables } from '@libs/permissions-shared-ts/world';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type {
  MutationCtx,
  MutationEnv,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { wrapMutationDb } from '@pkgs/sync-engine-shared-ts/wrap-mutation-db';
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
