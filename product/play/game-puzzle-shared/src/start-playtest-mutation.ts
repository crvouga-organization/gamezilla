import {
  defineMutation,
  rememberRead,
} from '@platform/sync-engine-shared/define-mutation';
import type {
  MutationCtx,
  MutationDb,
} from '@platform/sync-engine-shared/mutations-types';
import type { PuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type * as z from 'zod';
import { readContentAttempt } from './attempt-store';
import type { ContentAttempt } from './attempt-types';
import {
  requireAuthorOfDocument,
  scopedMutationDecider,
} from './content-author-access';
import type { ContentMutationCtx } from './content-store';
import {
  contentGame,
  readContentDocument,
  readContentDraft,
  requireDraftOf,
} from './content-store';
import type { ContentDocument, ContentDraft } from './content-types';
import { contentId } from './content-types';
import {
  attemptStartSchema,
  createContentAttempt,
  REUSED_ATTEMPT_IDS,
} from './create-attempt';

function isContentDocument(value: unknown): value is ContentDocument | null {
  return (
    value === null ||
    (typeof value === 'object' &&
      value !== null &&
      'id' in value &&
      'owner_id' in value)
  );
}

function isContentDraft(value: unknown): value is ContentDraft | null {
  return (
    value === null ||
    (typeof value === 'object' &&
      value !== null &&
      'id' in value &&
      'document_id' in value)
  );
}

function isContentAttempt(value: unknown): value is ContentAttempt | null {
  return (
    value === null ||
    (typeof value === 'object' &&
      value !== null &&
      'id' in value &&
      'puzzle_id' in value)
  );
}

const playtestStartArgs = attemptStartSchema
  .extend({ documentId: contentId, draftId: contentId })
  .strict();

type PlaytestStartArgs = z.infer<typeof playtestStartArgs>;

function readPlaytestAhead(tx: MutationDb, args: PlaytestStartArgs): void {
  void rememberRead(
    tx,
    `puzzle-content-document:${args.documentId}`,
    () => readContentDocument(tx, args.documentId),
    isContentDocument
  );
  void rememberRead(
    tx,
    `puzzle-content-draft:${args.draftId}`,
    () => readContentDraft(tx, args.draftId),
    isContentDraft
  );
  void rememberRead(
    tx,
    `puzzle-content-attempt:${args.attemptId}`,
    () => readContentAttempt(tx, args.attemptId),
    isContentAttempt
  );
}

async function runPlaytestStart(
  puzzlePacksCatalog: PuzzlePacksCatalog,
  baseCtx: MutationCtx,
  args: PlaytestStartArgs
): Promise<void> {
  const ctx: ContentMutationCtx = { ...baseCtx, puzzlePacksCatalog };
  const [rawDoc, rawDraft, existingAttempt, decider] = await Promise.all([
    rememberRead(
      ctx.tx,
      `puzzle-content-document:${args.documentId}`,
      () => readContentDocument(ctx.tx, args.documentId),
      isContentDocument
    ),
    rememberRead(
      ctx.tx,
      `puzzle-content-draft:${args.draftId}`,
      () => readContentDraft(ctx.tx, args.draftId),
      isContentDraft
    ),
    rememberRead(
      ctx.tx,
      `puzzle-content-attempt:${args.attemptId}`,
      () => readContentAttempt(ctx.tx, args.attemptId),
      isContentAttempt
    ),
    scopedMutationDecider(ctx),
  ]);
  const doc = await requireAuthorOfDocument(
    ctx,
    rawDoc,
    PERMISSION.puzzlesPlaytestContent,
    decider
  );
  const draft = requireDraftOf(doc, rawDraft);
  await createContentAttempt(
    ctx,
    args,
    {
      puzzleId: doc.id,
      sourceId: draft.id,
      gameId: doc.game_id,
      definition: draft.definition,
      mode: 'playtest',
      packRevisionId: null,
      rulesVersion: contentGame(ctx.puzzlePacksCatalog, doc.game_id)
        .rulesVersion,
    },
    { existing: existingAttempt }
  );
}

export const startPuzzlePlaytestMutation = (
  puzzlePacksCatalog: PuzzlePacksCatalog
) =>
  defineMutation({
    name: 'startPuzzlePlaytest',
    sealsAtWrite: true,
    retainRowsOnRejection: true,
    args: playtestStartArgs,
    constraintErrors: REUSED_ATTEMPT_IDS,
    readAhead: readPlaytestAhead,
    run: (baseCtx, args) => runPlaytestStart(puzzlePacksCatalog, baseCtx, args),
  });
