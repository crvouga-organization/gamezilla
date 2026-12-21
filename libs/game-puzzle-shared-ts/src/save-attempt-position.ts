import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  type MutationCtx,
  MutationError,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { finishWriteWave } from '@pkgs/sync-engine-shared-ts/predicted-write';
import type { AttemptPosition, ContentAttempt } from './attempt-types';

type SaveAttemptPositionArgs = {
  readonly attempt: ContentAttempt;
  readonly positionId: string;
  readonly parentId: string;
  readonly history: string;
  readonly onConflict: 'keep' | 'refuse';
  readonly existingPosition?: AttemptPosition | null;
  readonly activityOrder?: number;
  readonly afterWrite?: () => Promise<void>;
};

async function resolveExistingPosition(
  ctx: MutationCtx,
  args: SaveAttemptPositionArgs
): Promise<AttemptPosition | undefined> {
  if (args.existingPosition !== undefined) {
    return args.existingPosition ?? undefined;
  }
  const rows = await ctx.tx.query(
    sql<AttemptPosition>`SELECT * FROM puzzle_content_positions WHERE id = ${args.positionId}`
  );
  return rows[0];
}

function assertExistingPositionMatches(
  existing: AttemptPosition,
  args: SaveAttemptPositionArgs
): void {
  const matches =
    existing.attempt_id === args.attempt.id &&
    existing.parent_id === args.parentId &&
    existing.history === args.history;
  if (!matches)
    throw new MutationError(
      'PUZZLE_POSITION_ID_REUSED',
      'This position identity is already used. Save a new continuation.'
    );
}

function saveAttemptPositionKeep(
  ctx: MutationCtx,
  args: SaveAttemptPositionArgs,
  existing: AttemptPosition | undefined,
  activityOrderSql: ReturnType<typeof sql>
): Promise<unknown> {
  const writes: Promise<unknown>[] = [];
  if (existing === undefined) {
    writes.push(
      ctx.tx.run(sql`
        INSERT INTO puzzle_content_positions (id, owner_id, attempt_id, parent_id, history, conflicted)
        VALUES (${args.positionId}, ${args.attempt.owner_id}, ${args.attempt.id}, ${args.parentId}, ${args.history}, ${false})
      `)
    );
  }
  writes.push(
    ctx.tx.run(sql`
      UPDATE puzzle_content_attempts SET current_position_id = ${args.positionId},
        activity_order = ${activityOrderSql}
      WHERE id = ${args.attempt.id} AND current_position_id = ${args.parentId} AND deleted_at IS NULL
    `)
  );
  if (existing === undefined) {
    writes.push(
      ctx.tx.run(sql`
        UPDATE puzzle_content_positions SET conflicted = ${true}
        WHERE id = ${args.positionId}
          AND NOT EXISTS (
            SELECT 1 FROM puzzle_content_attempts
            WHERE id = ${args.attempt.id}
              AND current_position_id = ${args.positionId}
              AND deleted_at IS NULL
          )
      `)
    );
  }
  if (args.afterWrite !== undefined) writes.push(args.afterWrite());
  return finishWriteWave(ctx.tx, Promise.all(writes));
}

export async function saveAttemptPosition(
  ctx: MutationCtx,
  args: SaveAttemptPositionArgs
): Promise<void> {
  const existing = await resolveExistingPosition(ctx, args);
  if (existing !== undefined) assertExistingPositionMatches(existing, args);
  const activityOrderSql =
    args.activityOrder === undefined
      ? sql`(SELECT COALESCE(MAX(activity_order), 0) + 1 FROM puzzle_content_attempts WHERE owner_id = ${args.attempt.owner_id})`
      : sql`${args.activityOrder}`;
  if (args.onConflict === 'keep') {
    await saveAttemptPositionKeep(ctx, args, existing, activityOrderSql);
    return;
  }
  const [, changed] = await Promise.all([
    existing === undefined
      ? ctx.tx.run(sql`
        INSERT INTO puzzle_content_positions (id, owner_id, attempt_id, parent_id, history, conflicted)
        VALUES (${args.positionId}, ${args.attempt.owner_id}, ${args.attempt.id}, ${args.parentId}, ${args.history}, ${false})
      `)
      : Promise.resolve(),
    ctx.tx.run(sql`
      UPDATE puzzle_content_attempts SET current_position_id = ${args.positionId},
        activity_order = ${activityOrderSql}
      WHERE id = ${args.attempt.id} AND current_position_id = ${args.parentId} AND deleted_at IS NULL
    `),
    args.afterWrite?.() ?? Promise.resolve(),
  ]);
  if (changed.changes > 0 || existing !== undefined) return;
  throw new MutationError(
    'PUZZLE_CONTINUATION_CHANGED',
    'Your chosen continuation changed. Review the kept positions and choose again.'
  );
}
