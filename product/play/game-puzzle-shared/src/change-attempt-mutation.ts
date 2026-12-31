import { assert } from '@platform/assert-shared/singleton';
import sql from '@platform/sql-shared/sql';
import {
  defineMutation,
  rememberRead,
} from '@platform/sync-engine-shared/define-mutation';
import type {
  ForgottenRows,
  MutationCtx,
  MutationDb,
  SharedLater,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type { PuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import {
  readMutationPermissionSnapshot,
  requireInMutationSnapshot,
} from '@product/permissions-shared/mutation-permission-snapshot';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';
import { recordAttemptCompletion } from './attempt-completion';
import {
  advanceAttemptHistory,
  currentAttemptState,
  inStoredOrder,
} from './attempt-history';
import type { AttemptWithSourceRow } from './attempt-store';
import {
  readAttemptWithSourceFromTx,
  resolveAttemptDefinition,
} from './attempt-store';
import type {
  AttemptCommand,
  AttemptHistory,
  AttemptPosition,
} from './attempt-types';
import {
  attemptCommandSchema,
  decodeAttemptHistory,
  STEPS_SHARED_AFTER_PAUSE_MS,
} from './attempt-types';
import type { ContentMutationCtx } from './content-store';
import { contentGame } from './content-store';
import { contentId } from './content-types';
import { requireAttemptRules } from './create-attempt';
import { attemptActiveMsOverSteps } from './puzzle-clock';
import { saveAttemptPosition } from './save-attempt-position';

function readPositionPair(
  tx: MutationDb,
  parentId: string,
  positionId: string
): Promise<AttemptPosition[]> {
  return tx.query(
    sql<AttemptPosition>`SELECT * FROM puzzle_content_positions WHERE id IN (${parentId}, ${positionId})`
  );
}

function isAttemptWithSourceRows(
  value: unknown
): value is AttemptWithSourceRow[] {
  return Array.isArray(value);
}

function isAttemptPositionRows(value: unknown): value is AttemptPosition[] {
  return Array.isArray(value);
}

function attemptSourceKey(attemptId: string): string {
  return `puzzle-attempt-with-source:${attemptId}`;
}

function positionPairKey(parentId: string, positionId: string): string {
  return `puzzle-attempt-positions:${parentId}:${positionId}`;
}

async function loadChangeAttemptInputs(
  ctx: ContentMutationCtx,
  args: {
    readonly attemptId: string;
    readonly parentId: string;
    readonly positionId: string;
  }
) {
  const [attemptRows, permissions, positionRows] = await Promise.all([
    rememberRead(
      ctx.tx,
      attemptSourceKey(args.attemptId),
      () => readAttemptWithSourceFromTx(ctx.tx, args.attemptId),
      isAttemptWithSourceRows
    ),
    readMutationPermissionSnapshot(ctx),
    rememberRead(
      ctx.tx,
      positionPairKey(args.parentId, args.positionId),
      () => readPositionPair(ctx.tx, args.parentId, args.positionId),
      isAttemptPositionRows
    ),
  ]);
  const attempt = attemptRows[0] ?? null;
  requireInMutationSnapshot(permissions, PERMISSION.puzzlesEditAttempt, {
    puzzlePlayerId: attempt?.owner_id ?? '',
  });
  if (attempt === null)
    throw new MutationError(
      'PUZZLE_ATTEMPT_UNAVAILABLE',
      'Open one of your saved puzzle attempts.'
    );
  const parent = positionRows.find(
    (row) =>
      row.id === args.parentId &&
      row.attempt_id === args.attemptId &&
      row.deleted_at === null
  );
  if (parent === undefined)
    throw new MutationError(
      'PUZZLE_POSITION_UNAVAILABLE',
      'Open one of the kept puzzle continuations.'
    );
  const history = decodeAttemptHistory(parent.history);
  if (history === null)
    throw new MutationError(
      'PUZZLE_POSITION_INVALID',
      'Open another kept continuation. This one stays saved.'
    );
  return {
    attempt,
    definition: resolveAttemptDefinition(ctx, attempt),
    parent,
    history,
    existingPosition:
      positionRows.find((row) => row.id === args.positionId) ?? null,
  };
}

type Taken = {
  readonly history: AttemptHistory;
  readonly state: string;
};

function takeSteps(
  game: ReturnType<typeof contentGame>,
  definition: string,
  saved: AttemptHistory,
  args: ChangeAttemptArgs
): Taken {
  let taken: Taken = { history: saved, state: currentAttemptState(saved) };
  for (const command of attemptCommands(args)) {
    const history = advanceAttemptHistory({
      game,
      definition,
      history: inStoredOrder(taken.history),
      command,
    });
    const state = currentAttemptState(history);
    const validation = game.rules.validateState(definition, state);
    if (!validation.valid)
      throw new MutationError(
        'PUZZLE_POSITION_INVALID',
        validation.issues[0]?.message ?? 'Choose another kept position.'
      );
    taken = { history, state };
  }
  return taken;
}

function readChangeAttemptAhead(tx: MutationDb, args: ChangeAttemptArgs): void {
  void rememberRead(
    tx,
    attemptSourceKey(args.attemptId),
    () => readAttemptWithSourceFromTx(tx, args.attemptId),
    isAttemptWithSourceRows
  );
  void rememberRead(
    tx,
    positionPairKey(args.parentId, args.positionId),
    () => readPositionPair(tx, args.parentId, args.positionId),
    isAttemptPositionRows
  );
}

export const changePuzzleAttemptMutation = (
  puzzlePacksCatalog: PuzzlePacksCatalog
) =>
  defineMutation({
    name: 'changePuzzleAttempt',
    concerns: 'owner',
    sealsAtWrite: true,
    retainRowsOnRejection: true,
    sharedLater: STEPS_SHARED_LATER,
    args: changeAttemptArgs,
    readAhead: readChangeAttemptAhead,
    async run(baseCtx, args) {
      const ctx: ContentMutationCtx = { ...baseCtx, puzzlePacksCatalog };
      const { attempt, definition, parent, history, existingPosition } =
        await loadChangeAttemptInputs(ctx, args);
      const game = contentGame(ctx.puzzlePacksCatalog, attempt.game_id);
      requireAttemptRules(game, attempt.rules_version);
      const { history: next, state } = takeSteps(
        game,
        definition,
        history,
        args
      );
      const activeMs = attemptActiveMsOverSteps(
        attempt,
        ctx.env.now().getTime(),
        pausesBetweenSteps(args)
      );
      await saveAttemptPosition(ctx, {
        attempt,
        activeMs,
        positionId: args.positionId,
        parentId: parent.id,
        history: JSON.stringify(next),
        onConflict: 'keep',
        existingPosition,
        afterWrite: () =>
          recordAttemptCompletion(ctx, {
            attempt,
            positionId: args.positionId,
            game,
            definition,
            state,
            hintsUsed: next.hintsUsed ?? 0,
            activeMs,
          }),
      });
    },
  });

const MAX_EARLIER_STEPS = 500;
const MAX_JOINED_CHARACTERS = 12_000;
const LONGEST_PAUSE_MS = 86_400_000;

const earlierStepSchema = z
  .object({
    command: attemptCommandSchema,
    pauseAfterMs: z.number().int().min(-LONGEST_PAUSE_MS).max(LONGEST_PAUSE_MS),
  })
  .strict();

export const changeAttemptArgs = z
  .object({
    attemptId: contentId,
    parentId: contentId,
    positionId: contentId,
    command: attemptCommandSchema,
    earlier: z
      .array(earlierStepSchema)
      .min(1)
      .max(MAX_EARLIER_STEPS)
      .optional(),
  })
  .strict();

export type ChangeAttemptArgs = z.infer<typeof changeAttemptArgs>;

export function attemptCommands(
  args: ChangeAttemptArgs
): readonly AttemptCommand[] {
  return [...(args.earlier ?? []).map((step) => step.command), args.command];
}

export function pausesBetweenSteps(args: ChangeAttemptArgs): readonly number[] {
  return (args.earlier ?? []).map((step) => step.pauseAfterMs);
}

export function joinAttemptChanges(
  waiting: ChangeAttemptArgs,
  next: ChangeAttemptArgs,
  elapsedMs: number
): ChangeAttemptArgs | null {
  assert.ok(Number.isInteger(elapsedMs), 'a pause is whole milliseconds');
  const continues =
    next.earlier === undefined &&
    next.attemptId === waiting.attemptId &&
    next.parentId === waiting.positionId &&
    next.positionId !== waiting.parentId;
  const earlier = [
    ...(waiting.earlier ?? []),
    { command: waiting.command, pauseAfterMs: elapsedMs },
  ];
  if (
    !continues ||
    earlier.length > MAX_EARLIER_STEPS ||
    Math.abs(elapsedMs) > LONGEST_PAUSE_MS
  )
    return null;
  const joined = { ...next, parentId: waiting.parentId, earlier };
  return JSON.stringify(joined).length <= MAX_JOINED_CHARACTERS ? joined : null;
}

async function forgetPassedPosition(
  { tx }: MutationCtx,
  waiting: ChangeAttemptArgs,
  next: ChangeAttemptArgs
): Promise<ForgottenRows> {
  assert.ok(
    waiting.positionId !== next.positionId,
    'every step keeps its own position'
  );
  await Promise.all([
    tx.run(sql`
      DELETE FROM puzzle_content_positions
      WHERE puzzle_content_positions.id = ${waiting.positionId}
    `),
    tx.run(sql`
      UPDATE puzzle_content_positions SET parent_id = ${waiting.parentId}
      WHERE id = ${next.positionId}
    `),
  ]);
  return { puzzle_content_positions: [waiting.positionId] };
}

export const STEPS_SHARED_LATER: SharedLater<ChangeAttemptArgs> = {
  waitsMs: () => STEPS_SHARED_AFTER_PAUSE_MS,
  takesIn: { join: joinAttemptChanges, forget: forgetPassedPosition },
};
