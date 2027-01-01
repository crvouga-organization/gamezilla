import type { UserWritten } from '@product/moderation-shared/user-written';
import { type AttemptLibrary, newestFirst } from './attempt-library';
import type { ContentAttempt, ContentCompletion } from './attempt-types';
import type { ContentRevision, PackDefinition } from './content-types';
import { decodePackDefinition } from './puzzle-pack';
import type { PuzzlePacksLibrary } from './puzzle-packs-library';
import { type PuzzleStars, savedStars } from './puzzle-stars';

export type PackPuzzleProgress = {
  readonly puzzleId: string;
  readonly revisionId: string;
  readonly title: UserWritten<'puzzleTitle'>;
  readonly status: 'unplayed' | 'in-progress' | 'completed';
  readonly stars?: PuzzleStars | undefined;
  readonly attemptId: string | null;
};

/** One place in a pack, known before the puzzle that fills it has arrived. */
export type PackStep = {
  readonly revisionId: string | null;
  readonly completed: boolean;
};

function keepNewest(
  index: Map<string, ContentAttempt>,
  key: string,
  attempt: ContentAttempt
) {
  const saved = index.get(key);
  if (!saved || newestFirst(attempt, saved) < 0) index.set(key, attempt);
}

type PackPlayer = { owner: string; gameId: string; rulesVersion: number };

function currentAttempt(row: ContentAttempt, player: PackPlayer | undefined) {
  return (
    row.mode === 'ordinary' &&
    row.deleted_at === null &&
    (!player ||
      (row.owner_id === player.owner &&
        row.game_id === player.gameId &&
        row.rules_version === player.rulesVersion))
  );
}

export function indexPackAttempts(
  rows: AttemptLibrary['attempts'],
  player?: PackPlayer
) {
  const latestBySource = new Map<string, ContentAttempt>();
  const activeByPack = new Map<string, ContentAttempt>();
  const byPack = new Map<string, Map<string, ContentAttempt>>();
  for (const row of rows) {
    if (!currentAttempt(row, player)) continue;
    keepNewest(latestBySource, row.source_id, row);
    const pack = row.pack_revision_id;
    if (pack === null) continue;
    keepNewest(activeByPack, pack, row);
    const attempts = byPack.get(pack) ?? new Map<string, ContentAttempt>();
    keepNewest(attempts, row.source_id, row);
    byPack.set(pack, attempts);
  }
  return { latestBySource, activeByPack, byPack };
}

export function indexPackCompletions(
  completions: AttemptLibrary['completions'],
  owner?: string
) {
  const completed = new Map<string, ContentCompletion>();
  for (const row of completions) {
    if (
      row.deleted_at === null &&
      (owner === undefined || row.owner_id === owner)
    )
      completed.set(row.puzzle_revision_id, row);
  }
  return completed;
}

export function indexPacks(
  content: PuzzlePacksLibrary,
  play: AttemptLibrary,
  player?: PackPlayer
) {
  return {
    revisions: new Map(content.revisions.map((row) => [row.id, row])),
    positions: new Map(play.positions.map((row) => [row.id, row])),
    completed: indexPackCompletions(play.completions, player?.owner),
    ...indexPackAttempts(play.attempts, player),
  };
}

export type PackIndex = ReturnType<typeof indexPacks>;

export function packProgress(args: {
  readonly content: PuzzlePacksLibrary;
  readonly play: AttemptLibrary;
  readonly packRevisionId: string;
}) {
  return indexedPackProgress(
    indexPacks(args.content, args.play),
    args.packRevisionId
  );
}

const decoded = new WeakMap<ContentRevision, PackDefinition | null>();
export function packDefinition(pack: ContentRevision) {
  const previous = decoded.get(pack);
  if (previous !== undefined) return previous;
  const definition = decodePackDefinition(pack.definition);
  decoded.set(pack, definition);
  return definition;
}

function isSolved(
  completed: PackIndex['completed'],
  item: PackDefinition['items'][number]
): boolean {
  return item.revisionId !== null && completed.has(item.revisionId);
}

/** Where the player stands in the pack: what they have open, or the first unsolved. */
function currentStep(
  steps: readonly PackStep[],
  active: string | undefined
): string | null {
  const open = steps.filter((step) => !step.completed);
  const step = open.find((entry) => entry.revisionId === active) ?? open[0];
  return step?.revisionId ?? null;
}

export function indexedPackProgress(index: PackIndex, packRevisionId: string) {
  const { revisions, completed, latestBySource } = index;
  const pack = revisions.get(packRevisionId);
  const definition = pack?.kind === 'pack' ? packDefinition(pack) : null;
  if (definition === null) return null;
  const active = index.activeByPack.get(packRevisionId);
  const attempts = index.byPack.get(packRevisionId);
  function progressOf(
    item: PackDefinition['items'][number]
  ): PackPuzzleProgress | null {
    const revision =
      item.revisionId === null ? undefined : revisions.get(item.revisionId);
    if (!revision) return null;
    const attempt =
      attempts?.get(revision.id) ?? latestBySource.get(revision.id);
    const completion = completed.get(revision.id);
    return {
      puzzleId: item.puzzleId,
      revisionId: revision.id,
      title: revision.title,
      stars: completion && savedStars(completion.statistics),
      status: completion ? 'completed' : attempt ? 'in-progress' : 'unplayed',
      attemptId: attempt?.id ?? null,
    };
  }
  const items: PackPuzzleProgress[] = [];
  let next: PackPuzzleProgress | null = null;
  const steps = definition.items.map((item) => ({
    revisionId: item.revisionId,
    completed: isSolved(completed, item),
  }));
  const completedCount = steps.filter((step) => step.completed).length;
  for (const item of definition.items) {
    const puzzle = progressOf(item);
    if (!puzzle) continue;
    items.push(puzzle);
    if (puzzle.status === 'completed') continue;
    if (!next || active?.source_id === puzzle.revisionId) next = puzzle;
  }
  return {
    items,
    steps,
    current: currentStep(steps, active?.source_id),
    completedCount,
    total: definition.items.length,
    complete:
      definition.items.length > 0 && completedCount === definition.items.length,
    next,
  };
}
