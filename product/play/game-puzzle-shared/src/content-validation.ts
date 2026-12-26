import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type {
  PuzzleEvidence,
  PuzzleValidation,
} from '@platform/turn-game-shared/game-puzzle-packs';
import { allowedInMutation } from '@product/moderation-shared/mutation-content';
import { storedText } from '@product/moderation-shared/user-written';
import { readAttemptPosition, requireAttemptPlayer } from './attempt-store';
import { decodeAttemptHistory } from './attempt-types';
import { playtestEvidence, replayContentEvidence } from './content-evidence';
import type { ContentMutationCtx } from './content-store';
import { contentGame, readContentDraft } from './content-store';
import type { ContentDocument, ContentDraft } from './content-types';
import { validatePackDefinition } from './puzzle-pack';

export type ContentDraftCheck = {
  readonly validation: PuzzleValidation;
  readonly evidence: PuzzleEvidence | null;
};

async function referencedEvidence(
  ctx: ContentMutationCtx,
  doc: ContentDocument,
  draft: ContentDraft,
  playtestAttemptId: string
): Promise<PuzzleEvidence> {
  const game = contentGame(ctx.puzzlePacksCatalog, doc.game_id);
  const attempt = await requireAttemptPlayer(ctx, playtestAttemptId);
  const position = await readAttemptPosition(
    ctx.tx,
    attempt,
    attempt.current_position_id
  );
  const played = await readContentDraft(ctx.tx, attempt.source_id);
  const history = decodeAttemptHistory(position.history);
  if (history === null)
    throw new MutationError(
      'PUZZLE_PLAYTEST_UNAVAILABLE',
      'This playtest cannot be replayed. Complete a new playtest.'
    );
  return playtestEvidence({
    game,
    attempt,
    documentId: doc.id,
    playedDefinition: played?.definition ?? '',
    definition: draft.definition,
    history,
  });
}

function textProblem(
  ctx: ContentMutationCtx,
  draft: ContentDraft
): readonly [string, string] | null {
  const title = storedText(draft.title).trim();
  if (title.length === 0)
    return [
      'PUZZLE_TITLE_REQUIRED',
      'Name the puzzle or pack before publication.',
    ];
  if (!allowedInMutation(ctx.env, 'puzzleTitle', title))
    return [
      'PUZZLE_TITLE_NOT_ALLOWED',
      'That title isn’t allowed. Rename it before publication.',
    ];
  const description = storedText(draft.description).trim();
  if (!allowedInMutation(ctx.env, 'puzzleDescription', description))
    return [
      'PUZZLE_DESCRIPTION_NOT_ALLOWED',
      'That description isn’t allowed. Rewrite it before publication.',
    ];
  return null;
}

export async function validateContentDraft(
  ctx: ContentMutationCtx,
  doc: ContentDocument,
  draft: ContentDraft,
  playtestAttemptId?: string
): Promise<ContentDraftCheck> {
  const refused = (code: string, message: string): ContentDraftCheck => ({
    validation: { valid: false, issues: [{ code, message }] },
    evidence: null,
  });
  const problem = textProblem(ctx, draft);
  if (problem !== null) return refused(...problem);
  const game = contentGame(ctx.puzzlePacksCatalog, doc.game_id);
  if (doc.kind === 'pack')
    return {
      validation: await validatePackDefinition(ctx.tx, doc, draft.definition),
      evidence: null,
    };
  const structural = game.rules.validateDefinition(draft.definition);
  if (!structural.valid) return { validation: structural, evidence: null };
  const evidence =
    playtestAttemptId === undefined
      ? replayContentEvidence(game, draft.definition, draft.validation_solution)
      : await referencedEvidence(ctx, doc, draft, playtestAttemptId);
  if (
    evidence !== null &&
    !game.rules.complete(draft.definition, evidence.state)
  )
    return refused(
      'PUZZLE_PLAYTEST_INCOMPLETE',
      'Complete the playtest before using it as publication proof.'
    );
  return {
    validation:
      game.validatePublication?.(draft.definition, evidence ?? undefined) ??
      ({ valid: true } as const),
    evidence,
  };
}
