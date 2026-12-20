import type { ContentAttempt } from '@libs/game-puzzle-shared-ts/attempt-types';
import type {
  ContentBody,
  ContentDraft,
  ContentRevision,
} from '@libs/game-puzzle-shared-ts/content-types';
import {
  indexedPackProgress,
  indexPacks,
} from '@libs/game-puzzle-shared-ts/pack-progress';
import {
  type ContentText,
  useContentText,
} from '@libs/moderation-client-ts/use-content-text';
import type { ContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { useContentLibraryState } from '@libs/puzzle-draft-client-ts/library-context';
import type { PuzzleMoveTarget } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { createMemo } from 'solid-js';
import type {
  AttemptFigure,
  ContentAttemptPack,
  ContentAttemptSummary,
} from './puzzle-pack-stage-screen-view';

type IndexedPack = NonNullable<ReturnType<typeof indexedPackProgress>>;

export function summaryOf(
  attempt: Pick<ContentAttempt, 'id' | 'source_id' | 'pack_revision_id'>,
  source: ContentDraft | ContentRevision | undefined,
  text: ContentText
): ContentAttemptSummary {
  return {
    id: attempt.id,
    sourceId: attempt.source_id,
    packRevisionId: attempt.pack_revision_id,
    title: text.title(source),
    difficulty: source?.difficulty ?? '',
    description: text.description(source),
  };
}

function packStanding(
  pack: Pick<IndexedPack, 'items' | 'total' | 'completedCount'>,
  at: number
): Pick<ContentAttemptPack, 'solved' | 'segments'> {
  if (pack.items.length !== pack.total) return {};
  return {
    solved: pack.completedCount,
    segments: pack.items.map((item, index) =>
      item.status === 'completed' ? 'done' : index === at ? 'current' : 'open'
    ),
  };
}

export function useAttemptPack(
  attempt: () => ContentAttempt,
  solved: () => boolean
) {
  const data = useContentLibraryState();
  const text = useContentText();
  const id = createMemo(() => attempt().pack_revision_id);
  const pack = createMemo(() => {
    const packId = id();
    if (packId === null) return null;
    const index = indexPacks(data.content(), data.play());
    const edition = index.revisions.get(packId);
    const progress = indexedPackProgress(index, packId);
    return edition && progress ? { edition, ...progress } : null;
  });
  return createMemo(() => {
    const current = pack();
    if (!current) return { heading: null, next: null, complete: false };
    const { edition, items, total } = current;
    const { source_id: source, mode } = attempt();
    const at = items.findIndex((item) => item.revisionId === source);
    const heading =
      at < 0
        ? null
        : {
            title: text.title(edition),
            position: at + 1,
            total,
            ...packStanding(current, at),
          };
    if (!solved()) return { heading, next: null, complete: false };
    const unfinished = (item: (typeof items)[number]) =>
      item.revisionId !== source && item.status !== 'completed';
    const item =
      items.find((item, i) => i > at && unfinished(item)) ??
      items.find(unfinished) ??
      null;
    const complete =
      mode !== 'playtest' && at >= 0 && items.length === total && !item;
    const next = item && {
      packRevisionId: edition.id,
      revisionId: item.revisionId,
      title: item.title,
    };
    return { heading, next, complete };
  });
}

export type AttemptPack = ReturnType<ReturnType<typeof useAttemptPack>>;

export function readable(
  game: ContentGame,
  source: Pick<ContentBody, 'definition'>
): boolean {
  return game.content.rules.validateDefinition(source.definition).valid;
}

export function attemptFigures(
  game: ContentGame,
  definition: string,
  state: string | undefined
): AttemptFigure[] {
  if (state === undefined) return [];
  const values = game.content.statistics?.(definition, state) ?? {};
  return Object.entries(game.client.frame.stats).flatMap(([key, label]) => {
    const value = values[key];
    if (value === undefined) return [];
    const totalKey = game.client.frame.statTotals?.[key];
    const total = totalKey === undefined ? undefined : values[totalKey];
    return [
      {
        key,
        label: label(),
        value: total === undefined ? String(value) : `${value}/${total}`,
      },
    ];
  });
}

export function attemptMoveTarget(
  game: ContentGame,
  definition: string,
  state: string | undefined
): PuzzleMoveTarget | null {
  return state === undefined
    ? null
    : (game.content.moveTarget?.(definition, state) ?? null);
}

export function savedCompletion(
  data: ReturnType<typeof useContentLibraryState>,
  attempt: ContentAttempt
): boolean {
  return data
    .play()
    .completions.some(
      (completion) => completion.puzzle_revision_id === attempt.source_id
    );
}
