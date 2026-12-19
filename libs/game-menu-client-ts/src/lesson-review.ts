import type { SkillResult } from '@libs/how-to-play-client-ts/classroom';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { createKvState, useKvOptional } from '@pkgs/kv-root-client-ts/solid';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { type Accessor, createMemo, createSignal } from 'solid-js';

type Review = { owner: string; game: string; id: string; status: SkillResult };

const key = asKeyword('lessons.review/results-v1');
const codec = jsonKvCodec(
  asKeyword('lessons.review/entries'),
  (value): value is readonly unknown[] => Array.isArray(value)
);

function hasId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function hasStatus(value: unknown): value is { status: SkillResult } {
  return (
    !!value &&
    typeof value === 'object' &&
    'status' in value &&
    (value.status === 'clean' || value.status === 'assisted')
  );
}

function isReview(value: unknown): value is Review {
  if (!hasStatus(value)) return false;
  return (
    'owner' in value &&
    hasId(value.owner) &&
    'game' in value &&
    hasId(value.game) &&
    'id' in value &&
    hasId(value.id)
  );
}

function replaceReview(rows: readonly Review[], next: Review): Review[] {
  return [
    ...rows.filter(
      (row) =>
        row.owner !== next.owner || row.game !== next.game || row.id !== next.id
    ),
    next,
  ];
}

function reviewWriter(kv: Kv | undefined) {
  let pending: Review[] = [];
  return async (review: Review) => {
    if (!kv) return;
    pending = replaceReview(pending, review);
    const batch = pending.filter(
      (row) => row.owner === review.owner && row.game === review.game
    );
    try {
      await kv.tx(async (tx) => {
        const saved = await tx.get(key);
        const valid = saved
          ? (codec.decode(saved)?.filter(isReview) ?? [])
          : [];
        const outstanding = batch.filter((row) => pending.includes(row));
        if (outstanding.length)
          await tx.put(
            key,
            codec.encode(outstanding.reduce(replaceReview, valid))
          );
      });
    } catch {
      return;
    }
    pending = pending.filter((row) => !batch.includes(row));
  };
}

export function useLessonReview(
  owner: Accessor<string>,
  game: Accessor<string>
) {
  const [saved] = createKvState({ key, codec, default: [] });
  const [local, setLocal] = createSignal<Review[]>([]);
  const persist = reviewWriter(useKvOptional());
  const results = createMemo(() => {
    const actor = owner();
    const current = game();
    const statuses = new Map<string, SkillResult>();
    for (const row of [...saved().filter(isReview), ...local()]) {
      if (row.owner === actor && row.game === current)
        statuses.set(row.id, row.status);
    }
    return statuses;
  });
  return {
    reviewStatus: (id: string) => results().get(id),
    recordReview: (id: string, status: SkillResult) => {
      const review = { owner: owner(), game: game(), id, status };
      if (!isReview(review)) return;
      setLocal((rows) => replaceReview(rows, review));
      void persist(review);
    },
  };
}
