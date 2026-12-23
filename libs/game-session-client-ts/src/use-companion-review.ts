import {
  isNotable,
  isRegretted,
  type MoveVerdict,
} from '@pkgs/turn-game-shared-ts/game-companion';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import type {
  CompanionReview,
  CompanionReviewSide,
} from './companion-review-view';
import type { CompanionReading } from './use-companion-reading';

type Pointed = {
  readonly ply: number;
  readonly action: string;
  readonly label: string;
  readonly reason: string;
};

export function reviewQuery(
  verdict: MoveVerdict,
  sides: readonly CompanionReviewSide[]
) {
  const viewer = sides.find((side) => side.you);
  const player = viewer?.side === verdict.side;
  return {
    concept: 'moveReviewed',
    perspective: viewer ? (player ? 'player' : 'opponent') : 'spectator',
    mistake: isRegretted(verdict.grade),
    loosePiece: verdict.remarks.some((r) => r.topic === 'gift piece'),
    missedMate: verdict.remarks.some((r) => r.topic === 'slip missed mate'),
    missedCapture: verdict.remarks.some((r) => r.topic === 'slip free piece'),
  } as const;
}

export function currentReviewQuery(
  game: string,
  ply: number,
  review: CompanionReview | null
) {
  if (!review || game !== review.id) return null;
  const verdict = review.verdicts[ply - 1];
  if (!verdict || verdict.ply !== ply) return null;
  if (!isNotable(verdict.grade) && verdict.grade !== 'best') return null;
  return reviewQuery(verdict, review.sides);
}

export function useCompanionReview(
  reading: Accessor<CompanionReading | null>,
  id: Accessor<string>,
  sides: Accessor<readonly CompanionReviewSide[]>,
  seek: (ply: number) => void
) {
  const record = createMemo(() => {
    const result = reading();
    return result === null || result.retry ? null : id();
  });
  const pointer = createMemo(() => {
    if (record() === null) return null;
    const [read, write] = createSignal<Pointed | null>(null);
    return [read, write] as const;
  });
  const point = (
    target: ReturnType<typeof pointer>,
    verdict: MoveVerdict | null
  ): void => {
    if (!target || target !== pointer()) return;
    const better = verdict?.better ?? null;
    if (verdict === null || better === null) return;
    const ply = verdict.ply - 1;
    target[1]({ ...better, ply });
    seek(ply);
  };
  const review = createMemo((): CompanionReview | null => {
    const known = reading();
    const initialTarget = pointer();
    return known === null
      ? null
      : {
          ...known,
          id: id(),
          sides: sides(),
          pointed: initialTarget?.[0]() ?? null,
          onPoint: (verdict) => point(initialTarget, verdict),
        };
  });
  return {
    review,
    pointed: (ply: number): string | null => {
      const shown = pointer()?.[0]();
      return shown?.ply === ply ? shown.action : null;
    },
    seek: (ply: number): void => {
      pointer()?.[1](null);
      seek(ply);
    },
  };
}
