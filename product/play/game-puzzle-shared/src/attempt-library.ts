import sql from '@platform/sql-shared/sql';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import { currentAttemptState } from './attempt-history';
import {
  type AttemptHistory,
  type AttemptPosition,
  type ContentAttempt,
  type ContentCompletion,
  decodeAttemptHistory,
} from './attempt-types';
import type { PuzzlePacksLibrary } from './puzzle-packs-library';

export type AttemptLibrary = {
  readonly attempts: readonly ContentAttempt[];
  readonly positions: readonly AttemptPosition[];
  readonly completions: readonly ContentCompletion[];
};

export async function readAttemptLibrary(
  db: MutationDb
): Promise<AttemptLibrary> {
  return {
    attempts: await db.query(
      sql<ContentAttempt>`SELECT * FROM puzzle_content_attempts WHERE deleted_at IS NULL`
    ),
    positions: await db.query(
      sql<AttemptPosition>`SELECT * FROM puzzle_content_positions WHERE deleted_at IS NULL`
    ),
    completions: await db.query(
      sql<ContentCompletion>`SELECT * FROM puzzle_content_completions WHERE deleted_at IS NULL`
    ),
  };
}

export function attemptContinuations(
  library: AttemptLibrary,
  attemptId: string
): readonly AttemptPosition[] {
  const positions = library.positions.filter(
    (position) => position.attempt_id === attemptId
  );
  const parents = new Set(positions.map((position) => position.parent_id));
  return positions.filter((position) => !parents.has(position.id));
}

const projections = new WeakMap<
  AttemptPosition,
  {
    readonly game: PuzzlePacks;
    readonly definition: string;
    readonly result: ReturnType<typeof projectAttemptHistory>;
  }
>();

export function projectAttemptPosition(args: {
  readonly position: AttemptPosition;
  readonly definition: string;
  readonly game: PuzzlePacks;
}) {
  const { position, game, definition } = args;
  const saved = projections.get(position);
  if (saved?.game === game && saved.definition === definition)
    return saved.result;
  const history = decodeAttemptHistory(position.history);
  const result =
    history === null
      ? null
      : projectAttemptHistory({ game, definition, history });
  projections.set(position, { game, definition, result });
  return result;
}

export function projectAttemptHistory(args: {
  readonly history: AttemptHistory;
  readonly definition: string;
  readonly game: PuzzlePacks;
}) {
  const { history } = args;
  const state = currentAttemptState(history);
  const validation = args.game.rules.validateState(args.definition, state);
  if (!validation.valid) return null;
  return {
    state,
    hintsUsed: history.hintsUsed ?? 0,
    complete: args.game.rules.complete(args.definition, state),
    canUndo: args.game.history === 'snapshots' && history.cursor > 0,
    canRedo:
      args.game.history === 'snapshots' &&
      history.cursor < history.entries.length - 1,
  };
}

export type AttemptOpening =
  | { readonly kind: 'resume'; readonly attemptId: string }
  | { readonly kind: 'start' };

export function newestFirst(a: ContentAttempt, b: ContentAttempt): number {
  if (a.activity_order !== b.activity_order)
    return b.activity_order - a.activity_order;
  if (a.updated_at < b.updated_at) return 1;
  if (a.updated_at > b.updated_at) return -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

function startedBefore(attempt: ContentAttempt, ms: number): boolean {
  if (attempt.created_at === undefined || attempt.created_at === null)
    return false;
  return new Date(attempt.created_at).getTime() < ms;
}

function latestAttempt(
  play: AttemptLibrary,
  revisionId: string,
  packRevisionId: string | null,
  startedFrom: number
): ContentAttempt | undefined {
  const newer = (row: ContentAttempt, saved: ContentAttempt | undefined) =>
    !saved || newestFirst(row, saved) < 0 ? row : saved;
  let fallback: ContentAttempt | undefined;
  let inPack: ContentAttempt | undefined;
  for (const row of play.attempts) {
    if (
      row.mode !== 'ordinary' ||
      row.source_id !== revisionId ||
      row.deleted_at !== null ||
      startedBefore(row, startedFrom)
    )
      continue;
    if (row.pack_revision_id === packRevisionId) inPack = newer(row, inPack);
    else fallback = newer(row, fallback);
  }
  return inPack ?? fallback;
}

function attemptSolved(
  args: {
    readonly content: PuzzlePacksLibrary;
    readonly play: AttemptLibrary;
    readonly game: PuzzlePacks;
  },
  attempt: ContentAttempt
): boolean {
  const edition = args.content.revisions.find(
    (entry) => entry.id === attempt.source_id
  );
  const position = args.play.positions.find(
    (entry) => entry.id === attempt.current_position_id
  );
  if (edition === undefined || position === undefined) return false;
  return (
    projectAttemptPosition({
      position,
      definition: edition.definition,
      game: args.game,
    })?.complete ?? false
  );
}

export function chooseAttemptOpening(args: {
  readonly content: PuzzlePacksLibrary;
  readonly play: AttemptLibrary;
  readonly game: PuzzlePacks;
  readonly revisionId: string;
  readonly packRevisionId: string | null;
  readonly startedFrom?: number | undefined;
}): AttemptOpening {
  const latest = latestAttempt(
    args.play,
    args.revisionId,
    args.packRevisionId,
    args.startedFrom ?? Number.NEGATIVE_INFINITY
  );
  if (latest === undefined || attemptSolved(args, latest))
    return { kind: 'start' };
  return { kind: 'resume', attemptId: latest.id };
}
