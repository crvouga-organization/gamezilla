import {
  applyConsume,
  consumeQuotaMutation,
} from '@libs/permissions-shared-ts/consume-quota-mutation';
import { evaluateQuota } from '@libs/permissions-shared-ts/evaluate-quota';
import {
  readMutationPermissionSnapshot,
  requireInMutationSnapshot,
} from '@libs/permissions-shared-ts/mutation-permission-snapshot';
import {
  ACTION,
  PERMISSION,
} from '@libs/permissions-shared-ts/permission-catalog';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { PuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import { readContentAttempt } from './attempt-store';
import { decodePackDefinition } from './content-pack';
import type { ContentMutationCtx, EditionWithStatus } from './content-store';
import {
  readEditionWithStatus,
  readEditionWithStatusRows,
} from './content-store';
import { type ContentRevision, contentId } from './content-types';
import { attemptStartSchema, createContentAttempt } from './create-attempt';

function requirePackChoice(
  pack: EditionWithStatus | null,
  puzzle: ContentRevision
): void {
  if (
    pack?.kind !== 'pack' ||
    pack.document_status !== 'published' ||
    pack.game_id !== puzzle.game_id ||
    (decodePackDefinition(pack.definition)?.items.filter(
      (item) =>
        item.revisionId === puzzle.id && item.puzzleId === puzzle.document_id
    ).length ?? 0) !== 1
  )
    throw new MutationError(
      'PUZZLE_UNAVAILABLE',
      'Open an available pack and choose one of its puzzles.'
    );
}

function puzzlePlayConsumeArgs(attemptId: string) {
  const key = `${ACTION.puzzlePlayStart}:${attemptId}`;
  return {
    id: key,
    quota: ACTION.puzzlePlayStart,
    idempotencyKey: key,
    amount: 1,
  } as const;
}

function consumeClock(ctx: ContentMutationCtx) {
  const nowMs = (ctx.env.serverNow ?? ctx.env.now)().getTime();
  return {
    nowMs,
    clientAtMs: Math.min(ctx.env.now().getTime(), nowMs),
  };
}

async function startNewAttemptWithQuota(
  ctx: ContentMutationCtx,
  args: { readonly attemptId: string; readonly positionId: string },
  source: Parameters<typeof createContentAttempt>[2],
  consumeArgs: ReturnType<typeof puzzlePlayConsumeArgs>
): Promise<void> {
  const clock = consumeClock(ctx);
  const decision = await evaluateQuota(ctx.tx, {
    identity: ctx.env,
    quota: consumeArgs.quota,
    nowMs: clock.nowMs,
    clientAtMs: clock.clientAtMs,
    amount: consumeArgs.amount,
  });
  if (!decision.allowed) {
    throw new MutationError(
      decision.reason ?? 'not_granted',
      `Quota ${consumeArgs.quota} denied.`,
      { decision }
    );
  }
  await Promise.all([
    applyConsume(ctx.tx, ctx.env, consumeArgs, clock),
    createContentAttempt(ctx, args, source, null),
  ]);
}

export const startPuzzleAttemptMutation = (
  puzzleContents: PuzzleContentCatalog
) =>
  defineMutation({
    name: 'startPuzzleAttempt',
    sealsAtWrite: true,
    retainRowsOnRejection: true,
    args: attemptStartSchema
      .extend({ revisionId: contentId, packRevisionId: contentId.nullable() })
      .strict(),
    readAhead(tx, args) {
      void readEditionWithStatusRows(tx, args.revisionId);
      if (args.packRevisionId !== null) {
        void readEditionWithStatusRows(tx, args.packRevisionId);
      }
      void readContentAttempt(tx, args.attemptId);
    },
    async run(baseCtx, args) {
      const ctx: ContentMutationCtx = { ...baseCtx, puzzleContents };
      const consumeArgs = puzzlePlayConsumeArgs(args.attemptId);
      consumeQuotaMutation.readAhead?.(ctx.tx, consumeArgs, ctx.env);
      const [permissions, revision, pack, existingAttempt] = await Promise.all([
        readMutationPermissionSnapshot(ctx),
        readEditionWithStatus(ctx, args.revisionId),
        args.packRevisionId === null
          ? Promise.resolve(null)
          : readEditionWithStatus(ctx, args.packRevisionId),
        readContentAttempt(ctx.tx, args.attemptId),
      ]);
      requireInMutationSnapshot(permissions, PERMISSION.puzzlesPlay);
      if (revision?.kind !== 'puzzle')
        throw new MutationError(
          'PUZZLE_UNAVAILABLE',
          'This puzzle is not available. Choose an available puzzle.'
        );
      if (args.packRevisionId !== null) requirePackChoice(pack, revision);
      else if (revision.document_status !== 'published')
        throw new MutationError(
          'PUZZLE_UNAVAILABLE',
          'This puzzle is not available. Choose an available puzzle.'
        );
      const source = {
        puzzleId: revision.document_id,
        sourceId: revision.id,
        gameId: revision.game_id,
        definition: revision.definition,
        mode: 'ordinary' as const,
        packRevisionId: args.packRevisionId,
        rulesVersion: revision.rules_version,
      };
      if (existingAttempt !== null) {
        await createContentAttempt(ctx, args, source, existingAttempt);
        return;
      }
      await startNewAttemptWithQuota(ctx, args, source, consumeArgs);
    },
  });
