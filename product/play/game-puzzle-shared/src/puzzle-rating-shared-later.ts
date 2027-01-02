import type {
  SkippableChange,
  WaitingChange,
} from '@platform/sync-engine-shared/mutations-types';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';
import { PUZZLE_INTERACTION_KIND } from './interaction-entities';

type StartCandidate = {
  readonly ownerId: string;
  readonly puzzleId: string;
  readonly startedAt?: string | undefined;
};

const skippableQuotaSchema = z.object({
  quota: z.literal(ACTION.puzzleRatedSolve),
});

const skippableInteractionSchema = z.object({
  ownerId: z.string().min(1),
  puzzleId: z.string().min(1),
});

const absorbableStartSchema = z.object({
  ownerId: z.string().min(1),
  puzzleId: z.string().min(1),
  kind: z.literal(PUZZLE_INTERACTION_KIND.started),
});

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function absorbPuzzleStart<A extends StartCandidate>(
  earlier: WaitingChange,
  next: A
): A | null {
  if (
    earlier.name !== 'appendPuzzleInteraction' ||
    next.startedAt !== undefined
  ) {
    return null;
  }
  const parsed = absorbableStartSchema.safeParse(parseJson(earlier.args));
  if (
    !parsed.success ||
    parsed.data.ownerId !== next.ownerId ||
    parsed.data.puzzleId !== next.puzzleId
  ) {
    return null;
  }
  return { ...next, startedAt: earlier.createdAt };
}

export function canSkipForPuzzleRatingEntries(
  earlier: SkippableChange,
  ownerId: string,
  entries: readonly { readonly puzzleId: string }[]
): boolean {
  const raw = parseJson(earlier.args);
  if (raw === undefined) return false;
  if (earlier.name === 'consumeQuota') {
    return skippableQuotaSchema.safeParse(raw).success;
  }
  if (earlier.name !== 'appendPuzzleInteraction') return false;
  const parsed = skippableInteractionSchema.safeParse(raw);
  if (!parsed.success || parsed.data.ownerId !== ownerId) return false;
  return entries.every((entry) => entry.puzzleId !== parsed.data.puzzleId);
}
