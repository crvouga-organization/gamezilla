import * as z from 'zod';

export type ContentAttempt = {
  readonly id: string;
  readonly owner_id: string;
  readonly puzzle_id: string;
  readonly source_id: string;
  readonly game_id: string;
  readonly mode: 'ordinary' | 'playtest';
  readonly pack_revision_id: string | null;
  readonly current_position_id: string;
  readonly activity_order: number;
  readonly rules_version: number;
  readonly deleted_at: string | null;
  readonly created_at?: string | null;
  readonly updated_at: string;
  readonly active_ms?: number | null;
};

export type AttemptPosition = {
  readonly id: string;
  readonly owner_id: string;
  readonly attempt_id: string;
  readonly parent_id: string | null;
  readonly history: string;
  readonly conflicted: boolean | 0 | 1;
  readonly deleted_at: string | null;
};

export type ContentCompletion = {
  readonly id: string;
  readonly owner_id: string;
  readonly puzzle_id: string;
  readonly puzzle_revision_id: string;
  readonly attempt_id: string;
  readonly position_id: string;
  readonly statistics: string;
  readonly best_moves?: number | null;
  readonly best_duration_ms?: number | null;
  readonly deleted_at: string | null;
};

export const attemptCommandSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('play'),
      action: z.string().max(65_536),
      hint: z.literal(true).optional(),
    })
    .strict(),
  z.object({ kind: z.literal('undo') }).strict(),
  z.object({ kind: z.literal('redo') }).strict(),
]);
export type AttemptCommand = z.infer<typeof attemptCommandSchema>;

export const ATTEMPT_HISTORY_KEYFRAME = 32;

const attemptHistorySchema = z
  .object({
    entries: z
      .array(
        z
          .object({
            action: z.string().nullable(),
            state: z.string().optional(),
          })
          .strict()
      )
      .min(1)
      .max(10_000),
    hintsUsed: z.number().int().nonnegative().optional(),
    cursor: z.number().int().min(0).max(9_999),
  })
  .strict();
export type AttemptHistory = z.infer<typeof attemptHistorySchema>;

export function decodeAttemptHistory(text: string): AttemptHistory | null {
  try {
    const parsed = attemptHistorySchema.safeParse(JSON.parse(text));
    if (!parsed.success) return null;
    const { entries, cursor } = parsed.data;
    const replayable = entries.every(
      (entry, index) =>
        (index === 0 || entry.action !== null) &&
        (index % ATTEMPT_HISTORY_KEYFRAME !== 0 || entry.state !== undefined)
    );
    return replayable &&
      cursor < entries.length &&
      entries[cursor]?.state !== undefined
      ? parsed.data
      : null;
  } catch {
    return null;
  }
}

export const STEP_SHARED_WITHIN_MS = 300_000;
export const STEPS_SHARED_AFTER_PAUSE_MS = 30_000;
export const RATING_FOLLOWS_WITHIN_MS = 2_000;
