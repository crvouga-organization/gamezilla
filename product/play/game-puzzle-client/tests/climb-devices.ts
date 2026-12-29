import { present } from '@platform/assert-shared/present';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { createMutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import { sealChanges } from '@platform/sync-engine-snapshots-client/waiting-changes';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import { createPuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import {
  type ChangeAttemptArgs,
  changeAttemptArgs,
  changePuzzleAttemptMutation,
} from '@product/game-puzzle-shared/change-attempt-mutation';
import { CONTENT_TABLES } from '@product/game-puzzle-shared/content-tables';
import { createPuzzleContentMutation } from '@product/game-puzzle-shared/create-content-mutation';
import { publishPuzzleContentMutation } from '@product/game-puzzle-shared/publish-content-mutation';
import { startPuzzleAttemptMutation } from '@product/game-puzzle-shared/start-attempt-mutation';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { uniqueTables } from '@product/permissions-shared/world';

const TOP = 4;
const DEFINITION = 'climb:0';
const DEVICE = 'device';

function heightOf(state: string): number {
  return Number(state.slice('climb:'.length));
}

const CLIMB: PuzzlePacks = {
  rulesVersion: 1,
  history: 'snapshots',
  rules: {
    validateDefinition: () => ({ valid: true }),
    initial: (definition) => ({ accepted: true, state: definition }),
    validateState: () => ({ valid: true }),
    apply: (_definition, state, action) => {
      const height = heightOf(state) + (action === 'up' ? 1 : -1);
      return height < 0 || height > TOP
        ? {
            accepted: false,
            issues: [{ code: 'CLIMB_OUTSIDE', message: 'Stay on the wall.' }],
          }
        : { accepted: true, state: `climb:${String(height)}` };
    },
    complete: (_definition, state) => heightOf(state) === TOP,
  },
};

const CATALOG = createPuzzlePacksCatalog([{ id: 'climb', puzzlePacks: CLIMB }]);
const STEP = changePuzzleAttemptMutation(CATALOG);
const { sharedLater: _joining, ...STEP_ON_ITS_OWN } = STEP;

type QueuedChange = Parameters<typeof sealChanges>[1][number];

export type SentStep = {
  readonly args: ChangeAttemptArgs;
  readonly atMs: number;
};

export type Outcome = {
  readonly attempt: {
    readonly current_position_id: string;
    readonly active_ms: number | null;
  };
  readonly position: {
    readonly history: string;
    readonly conflicted: boolean;
  } | null;
  readonly completions: readonly Record<string, unknown>[];
};

async function openTables() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await ensureFrameworkSchema(db);
  await reconcileSqliteSchema(
    db,
    registerTables(uniqueTables([...CONTENT_TABLES]))
  );
  return db;
}

async function openPhone() {
  const db = await openTables();
  let nowMs = 0;
  let ids = 0;
  const createId = () => {
    ids += 1;
    return `00000000-0000-4000-8000-${ids.toString(16).padStart(12, '0')}`;
  };
  const phone = createMutationClient({
    db,
    env: {
      actorId: 'alice',
      deviceId: DEVICE,
      accountId: null,
      isAnon: true,
      now: () => new Date(nowMs),
      createId,
      contentRules: shippedModerationRules().current(),
    },
    ids: { clientId: DEVICE },
    connectivity: { isOnline: () => true },
    createId,
  });
  return {
    db,
    mutate: phone.mutate,
    setNow: (ms: number) => {
      nowMs = ms;
    },
    arrange: async (change: ReturnType<typeof phone.mutate>) => {
      const { ok } = await change;
      if (!ok) throw new Error('The arranged change was refused');
    },
  };
}

type Phone = Awaited<ReturnType<typeof openPhone>>;

async function publishWall({ db, mutate, arrange }: Phone): Promise<string> {
  const names = { documentId: 'wall', draftId: 'wall-first' };
  await arrange(
    mutate(createPuzzleContentMutation(CATALOG), {
      ...names,
      gameId: 'climb',
      kind: 'puzzle',
      body: {
        title: 'Wall',
        description: 'A gentle beginning',
        difficulty: 'Hard',
        definition: DEFINITION,
      },
    })
  );
  await arrange(mutate(publishPuzzleContentMutation(CATALOG), names));
  const [revision] = await db.query(sql<{ id: string }>`
    SELECT id FROM puzzle_content_revisions WHERE document_id = ${'wall'}
  `);
  return present(revision, 'published edition').id;
}

async function readOutcome(
  db: Phone['db'],
  attemptId: string,
  last: string
): Promise<Outcome> {
  const [attempts, positions, completions] = await Promise.all([
    db.query(sql<Outcome['attempt']>`
      SELECT current_position_id, active_ms FROM puzzle_content_attempts
      WHERE id = ${attemptId}
    `),
    db.query(sql<{ history: string; conflicted: boolean | 0 | 1 }>`
      SELECT history, conflicted FROM puzzle_content_positions
      WHERE id = ${last}
    `),
    db.query(sql<Record<string, unknown>>`
      SELECT attempt_id, position_id, statistics, best_moves, best_duration_ms
      FROM puzzle_content_completions
    `),
  ]);
  const [position] = positions;
  return {
    attempt: present(attempts[0], 'the attempt'),
    position:
      position === undefined
        ? null
        : { ...position, conflicted: Boolean(position.conflicted) },
    completions,
  };
}

async function takeQueued(db: Phone['db']): Promise<readonly SentStep[]> {
  const queued = await db.query(sql<QueuedChange>`
    SELECT * FROM sync_engine_mutations WHERE deleted_at IS NULL ORDER BY seq, id
  `);
  const sealed = await sealChanges(db, queued);
  await db.run(sql`DELETE FROM sync_engine_mutations`);
  return sealed.map((row) => ({
    args: changeAttemptArgs.parse(JSON.parse(row.args)),
    atMs: Date.parse(row.created_at),
  }));
}

export async function openClimbDevice() {
  const phone = await openPhone();
  const { db, mutate, arrange, setNow } = phone;
  const revisionId = await publishWall(phone);
  return {
    async begin(attemptId: string, atMs: number): Promise<void> {
      setNow(atMs);
      await db.run(sql`DELETE FROM puzzle_content_completions`);
      await db.run(sql`DELETE FROM permissions_quota_ledger`);
      await arrange(
        mutate(startPuzzleAttemptMutation(CATALOG), {
          attemptId,
          positionId: `${attemptId}-start`,
          revisionId,
          packRevisionId: null,
        })
      );
      await db.run(sql`DELETE FROM sync_engine_mutations`);
    },
    async step(
      { args, atMs }: SentStep,
      { alone }: { readonly alone: boolean }
    ): Promise<boolean> {
      setNow(atMs);
      const { ok } = await mutate(alone ? STEP_ON_ITS_OWN : STEP, args);
      return ok;
    },
    send: () => takeQueued(db),
    outcome: (attemptId: string, last: string) =>
      readOutcome(db, attemptId, last),
    async keptPositions(attemptId: string): Promise<number> {
      const rows = await db.query(sql<{ id: string }>`
        SELECT id FROM puzzle_content_positions WHERE attempt_id = ${attemptId}
      `);
      return rows.length;
    },
    close: () => db.disconnect(),
  };
}

export type ClimbDevice = Awaited<ReturnType<typeof openClimbDevice>>;
