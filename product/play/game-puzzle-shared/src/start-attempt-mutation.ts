import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type { PuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import {
  consumeQuotaMutation,
  prepareConsume,
  REUSED_CHARGE_IDS,
  writeConsumeCharge,
} from '@product/permissions-shared/consume-quota-mutation';
import {
  readMutationPermissionSnapshot,
  requireInMutationSnapshot,
} from '@product/permissions-shared/mutation-permission-snapshot';
import {
  ACTION,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import { readContentAttempt } from './attempt-store';
import { STEP_SHARED_WITHIN_MS } from './attempt-types';
import type { ContentMutationCtx, EditionWithStatus } from './content-store';
import {
  readEditionWithStatus,
  readEditionWithStatusRows,
} from './content-store';
import { type ContentRevision, contentId } from './content-types';
import {
  attemptStartSchema,
  createContentAttempt,
  REUSED_ATTEMPT_IDS,
} from './create-attempt';
import { decodePackDefinition } from './puzzle-pack';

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
  const prepared = await prepareConsume(ctx.tx, ctx.env, consumeArgs, clock);
  await createContentAttempt(ctx, args, source, {
    existing: null,
    extraWrites: () =>
      prepared === null ? [] : [writeConsumeCharge(ctx.tx, prepared)],
  });
}

function unavailable(): MutationError {
  return new MutationError(
    'PUZZLE_UNAVAILABLE',
    'This puzzle is not available. Choose an available puzzle.'
  );
}

export const startPuzzleAttemptMutation = (
  puzzlePacksCatalog: PuzzlePacksCatalog
) =>
  defineMutation({
    name: 'startPuzzleAttempt',
    concerns: 'owner',
    sealsAtWrite: true,
    sharedLater: { waitsMs: () => STEP_SHARED_WITHIN_MS },
    retainRowsOnRejection: true,
    args: attemptStartSchema
      .extend({ revisionId: contentId, packRevisionId: contentId.nullable() })
      .strict(),
    constraintErrors: { ...REUSED_ATTEMPT_IDS, ...REUSED_CHARGE_IDS },
    readAhead(tx, args) {
      void readEditionWithStatusRows(tx, args.revisionId);
      if (args.packRevisionId !== null) {
        void readEditionWithStatusRows(tx, args.packRevisionId);
      }
      void readContentAttempt(tx, args.attemptId).catch(() => undefined);
    },
    async run(baseCtx, args) {
      const ctx: ContentMutationCtx = { ...baseCtx, puzzlePacksCatalog };
      const consumeArgs = puzzlePlayConsumeArgs(args.attemptId);
      consumeQuotaMutation.readAhead?.(
        ctx.tx,
        consumeArgs,
        ctx.env,
        () => consumeClock(ctx).nowMs
      );
      const [permissions, revision, pack, existingAttempt] = await Promise.all([
        readMutationPermissionSnapshot(ctx),
        readEditionWithStatus(ctx, args.revisionId),
        args.packRevisionId === null
          ? Promise.resolve(null)
          : readEditionWithStatus(ctx, args.packRevisionId),
        readContentAttempt(ctx.tx, args.attemptId),
      ]);
      requireInMutationSnapshot(permissions, PERMISSION.puzzlesPlay);
      if (revision?.kind !== 'puzzle') throw unavailable();
      if (args.packRevisionId !== null) requirePackChoice(pack, revision);
      else if (revision.document_status !== 'published') throw unavailable();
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
        await createContentAttempt(ctx, args, source, {
          existing: existingAttempt,
        });
        return;
      }
      await startNewAttemptWithQuota(ctx, args, source, consumeArgs);
    },
  });
