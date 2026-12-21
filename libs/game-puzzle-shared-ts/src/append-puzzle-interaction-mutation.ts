import { applyConsume } from '@libs/permissions-shared-ts/consume-quota-mutation';
import { ACTION } from '@libs/permissions-shared-ts/permission-catalog';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import type {
  MutationDb,
  MutationEnv,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { finishWriteWave } from '@pkgs/sync-engine-shared-ts/predicted-write';
import * as z from 'zod';

import { PUZZLE_INTERACTION_KIND } from './interaction-entities';
import { puzzleAttemptedEvent, puzzleCompletedEvent } from './telemetry';

const interactionArgs = z.object({
  interactionId: z.string().min(1),
  ownerId: z.string().min(1),
  puzzleId: z.string().min(1),
  puzzleRating: z.number().int().nonnegative(),
  kind: z.enum(PUZZLE_INTERACTION_KIND),
  solveIdx: z.number().int().nonnegative(),
  uci: z.string().nullable().optional(),
  correct: z.boolean().nullable().optional(),
});

export type AppendPuzzleInteractionInput = Omit<
  z.infer<typeof interactionArgs>,
  'interactionId'
>;

const INTERACTION_EVENT = {
  [PUZZLE_INTERACTION_KIND.started]: puzzleAttemptedEvent,
  [PUZZLE_INTERACTION_KIND.solved]: puzzleCompletedEvent,
} as const;

function correctFlag(correct: boolean | null | undefined): 0 | 1 | null {
  if (correct === undefined || correct === null) return null;
  return correct ? 1 : 0;
}

async function consumeHintQuota(
  tx: MutationDb,
  env: MutationEnv,
  interactionId: string
): Promise<void> {
  const nowMs = (env.serverNow ?? env.now)().getTime();
  const key = `${ACTION.puzzleHintUse}:${interactionId}`;
  await applyConsume(
    tx,
    env,
    {
      id: key,
      quota: ACTION.puzzleHintUse,
      idempotencyKey: key,
      amount: 1,
    },
    {
      nowMs,
      clientAtMs: Math.min(env.now().getTime(), nowMs),
    }
  );
}

export const appendPuzzleInteractionMutation = defineMutation({
  name: 'appendPuzzleInteraction',
  sealsAtWrite: true,
  args: interactionArgs,
  async run({ tx, env }, args) {
    if (args.ownerId !== env.actorId) {
      throw new MutationError(
        'CHESS_WRITE_DENIED',
        'You can only update your own puzzle activity.'
      );
    }
    if (args.kind === PUZZLE_INTERACTION_KIND.usedHint) {
      await consumeHintQuota(tx, env, args.interactionId);
    }
    const event =
      args.kind === PUZZLE_INTERACTION_KIND.started ||
      args.kind === PUZZLE_INTERACTION_KIND.solved
        ? INTERACTION_EVENT[args.kind]
        : undefined;
    await finishWriteWave(
      tx,
      Promise.all([
        tx.run(sql`
        INSERT INTO chess_puzzle_interactions (
          id, owner_id, puzzle_id, puzzle_rating, kind, solve_idx, uci, correct,
          "at", activity_order
        )
        VALUES (
          ${args.interactionId}, ${args.ownerId}, ${args.puzzleId},
          ${args.puzzleRating}, ${args.kind}, ${args.solveIdx},
          ${args.uci ?? null}, ${correctFlag(args.correct)},
          ${env.now().toISOString()},
          (SELECT COALESCE(MAX(activity_order), 0) + 1 FROM chess_puzzle_interactions WHERE owner_id = ${args.ownerId})
        )
        ON CONFLICT (id) DO NOTHING
      `),
        event === undefined
          ? Promise.resolve()
          : event.record(
              { tx, env },
              {
                id: `${args.ownerId}:${args.puzzleId}:${args.solveIdx}:${args.kind}`,
                attributes: {
                  'puzzle.id': args.puzzleId,
                  'subject.id': env.actorId,
                },
              }
            ),
      ])
    );
  },
});
