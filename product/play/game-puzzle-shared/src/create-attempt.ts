import sql from '@platform/sql-shared/sql';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import * as z from 'zod';
import { recordAttemptCompletion } from './attempt-completion';
import { readAttemptPosition, readContentAttempt } from './attempt-store';
import type { ContentAttempt } from './attempt-types';
import type { ContentMutationCtx } from './content-store';
import { contentGame } from './content-store';
import { contentId } from './content-types';

export const attemptStartSchema = z.object({
  attemptId: contentId,
  positionId: contentId,
});
export type AttemptStart = z.infer<typeof attemptStartSchema>;
export type AttemptSource = {
  readonly puzzleId: string;
  readonly sourceId: string;
  readonly gameId: string;
  readonly definition: string;
  readonly mode: 'ordinary' | 'playtest';
  readonly packRevisionId: string | null;
  readonly rulesVersion: number;
};

export function requireAttemptRules(
  game: PuzzlePacks,
  rulesVersion: number
): void {
  if (rulesVersion !== game.rulesVersion)
    throw new MutationError(
      'PUZZLE_RULES_CHANGED',
      'This puzzle needs a version of the app with its rules. Your saved attempts stay kept.'
    );
}

export const REUSED_ATTEMPT_IDS = {
  puzzle_content_attempts_pkey: {
    code: 'PUZZLE_ATTEMPT_ID_REUSED',
    message: 'This attempt identity is already used. Start a new attempt.',
  },
  puzzle_content_positions_pkey: {
    code: 'PUZZLE_POSITION_ID_REUSED',
    message: 'Choose a new starting position identity.',
  },
} as const;

async function reopenContentAttempt(
  ctx: ContentMutationCtx,
  args: AttemptStart,
  existing: ContentAttempt,
  source: AttemptSource
): Promise<void> {
  if (
    existing.owner_id !== ctx.env.actorId ||
    existing.puzzle_id !== source.puzzleId ||
    existing.source_id !== source.sourceId ||
    existing.mode !== source.mode ||
    existing.pack_revision_id !== source.packRevisionId
  )
    throw new MutationError(
      'PUZZLE_ATTEMPT_ID_REUSED',
      'This attempt identity is already used. Start a new attempt.'
    );
  const first = await readAttemptPosition(ctx.tx, existing, args.positionId);
  if (first.parent_id !== null)
    throw new MutationError(
      'PUZZLE_POSITION_ID_REUSED',
      'Choose a new starting position identity.'
    );
}

function buildContentAttempt(
  ctx: ContentMutationCtx,
  args: AttemptStart,
  source: AttemptSource,
  rulesVersion: number
): ContentAttempt {
  return {
    id: args.attemptId,
    owner_id: ctx.env.actorId,
    puzzle_id: source.puzzleId,
    source_id: source.sourceId,
    game_id: source.gameId,
    mode: source.mode,
    pack_revision_id: source.packRevisionId,
    current_position_id: args.positionId,
    activity_order: 0,
    rules_version: rulesVersion,
    deleted_at: null,
    created_at: ctx.env.now().toISOString(),
    updated_at: ctx.env.now().toISOString(),
    active_ms: 0,
  };
}

function insertContentAttempt(
  ctx: ContentMutationCtx,
  args: AttemptStart,
  attempt: ContentAttempt
): Promise<unknown> {
  return ctx.tx.run(sql`
    INSERT INTO puzzle_content_attempts (id, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id, current_position_id, activity_order, rules_version, active_ms)
    VALUES (${attempt.id}, ${attempt.owner_id}, ${attempt.puzzle_id}, ${attempt.source_id}, ${attempt.game_id}, ${attempt.mode}, ${attempt.pack_revision_id}, ${args.positionId}, (SELECT COALESCE(MAX(activity_order), 0) + 1 FROM puzzle_content_attempts WHERE owner_id = ${attempt.owner_id}), ${attempt.rules_version}, ${0})
  `);
}

function insertStartingPosition(
  ctx: ContentMutationCtx,
  attempt: ContentAttempt,
  positionId: string,
  state: string
): Promise<unknown> {
  const history = JSON.stringify({
    entries: [{ action: null, state }],
    cursor: 0,
  });
  return ctx.tx.run(sql`
    INSERT INTO puzzle_content_positions (id, owner_id, attempt_id, parent_id, history, conflicted)
    VALUES (${positionId}, ${attempt.owner_id}, ${attempt.id}, ${null}, ${history}, ${false})
  `);
}

export async function createContentAttempt(
  ctx: ContentMutationCtx,
  args: AttemptStart,
  source: AttemptSource,
  options?: {
    readonly existing?: ContentAttempt | null;
    readonly extraWrites?: () => readonly Promise<unknown>[];
  }
): Promise<void> {
  const existing =
    options?.existing === undefined
      ? await readContentAttempt(ctx.tx, args.attemptId)
      : options.existing;
  if (existing !== null)
    return reopenContentAttempt(ctx, args, existing, source);
  const game = contentGame(ctx.puzzlePacksCatalog, source.gameId);
  requireAttemptRules(game, source.rulesVersion);
  await game.prepare?.();
  const initial = game.rules.initial(source.definition);
  if (!initial.accepted)
    throw new MutationError(
      'PUZZLE_DETAILS_INVALID',
      initial.issues[0]?.message ?? 'Choose a valid puzzle.'
    );
  const attempt = buildContentAttempt(ctx, args, source, game.rulesVersion);
  await finishWriteWave(
    ctx.tx,
    Promise.all([
      insertContentAttempt(ctx, args, attempt),
      insertStartingPosition(ctx, attempt, args.positionId, initial.state),
      recordAttemptCompletion(ctx, {
        attempt,
        positionId: args.positionId,
        game,
        definition: source.definition,
        state: initial.state,
        hintsUsed: 0,
        activeMs: 0,
      }),
      ...(options?.extraWrites?.() ?? []),
    ])
  );
}
