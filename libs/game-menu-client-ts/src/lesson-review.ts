import type { SkillResult } from '@libs/how-to-play-client-ts/classroom';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { useKvOptional } from '@pkgs/kv-root-client-ts/solid';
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

async function readReviews(kv: Kv): Promise<Review[]> {
  const saved = await kv.get(key);
  return saved ? (codec.decode(saved)?.filter(isReview) ?? []) : [];
}

function matchesScope(row: Review, owner: string, game: string): boolean {
  return row.owner === owner && row.game === game;
}

function scopeKey(owner: string, game: string): string {
  return `${owner}\0${game}`;
}

function createReviews(kv?: Kv) {
  const [rows, setRows] = createSignal<Review[]>([]);
  const clearedScopes = new Set<string>();
  if (kv) {
    void readReviews(kv)
      .then((saved) =>
        setRows((local) => {
          const kept = saved.filter(
            (row) => !clearedScopes.has(scopeKey(row.owner, row.game))
          );
          return local.reduce(replaceReview, kept);
        })
      )
      .catch(() => undefined);
  }

  let pending: Review[] = [];
  async function record(review: Review) {
    setRows((previous) => replaceReview(previous, review));
    if (!kv) return;
    pending = replaceReview(pending, review);
    const batch = pending.filter(
      (row) => row.owner === review.owner && row.game === review.game
    );
    try {
      await kv.tx(async (tx) => {
        const valid = await readReviews(tx);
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
  }

  async function clear(owner: string, game: string) {
    clearedScopes.add(scopeKey(owner, game));
    setRows((previous) =>
      previous.filter((row) => !matchesScope(row, owner, game))
    );
    pending = pending.filter((row) => !matchesScope(row, owner, game));
    if (!kv) return;
    try {
      await kv.tx(async (tx) => {
        const valid = await readReviews(tx);
        const remaining = valid.filter(
          (row) => !matchesScope(row, owner, game)
        );
        const newer = pending.filter((row) => matchesScope(row, owner, game));
        await tx.put(
          key,
          codec.encode(newer.reduce(replaceReview, remaining))
        );
      });
    } catch {
      return;
    }
  }

  return { rows, record, clear };
}

const devices = new WeakMap<Kv, ReturnType<typeof createReviews>>();

export function useLessonReview(
  owner: Accessor<string>,
  game: Accessor<string>
) {
  const kv = useKvOptional();
  const reviews = kv ? (devices.get(kv) ?? createReviews(kv)) : createReviews();
  if (kv) devices.set(kv, reviews);
  const results = createMemo(() => {
    const actor = owner();
    const current = game();
    const statuses = new Map<string, SkillResult>();
    for (const row of reviews.rows()) {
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
      void reviews.record(review);
    },
    clearReviews: () => {
      const actor = owner();
      const current = game();
      if (!hasId(actor) || !hasId(current)) return Promise.resolve();
      return reviews.clear(actor, current);
    },
  };
}
