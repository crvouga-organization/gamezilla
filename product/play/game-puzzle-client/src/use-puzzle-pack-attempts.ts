import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { withWatchProgram } from '@platform/sync-engine-snapshots-client/sql-watch';
import { useMyId } from '@product/auth-client/use-current-user';
import type { AttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import type {
  AttemptPosition,
  ContentAttempt,
  ContentCompletion,
} from '@product/game-puzzle-shared/attempt-types';
import { type Accessor, createMemo } from 'solid-js';
import { ATTEMPT_SUMMARY } from './attempt-summary';

import { useAttemptSummaries } from './use-attempt-summaries';

type PositionHead = Pick<AttemptPosition, 'id' | 'owner_id' | 'attempt_id'> & {
  readonly parent_id?: string | null;
};

const EMPTY_LIBRARY: AttemptLibrary = {
  attempts: [],
  positions: [],
  completions: [],
};

function positionQuery(
  gameId: string,
  ownerId: string,
  attemptId: string | null
) {
  return attemptId === null
    ? withWatchProgram(
        sql<AttemptPosition>`SELECT p.* FROM puzzle_content_attempts a INNER JOIN puzzle_content_positions p ON p.id = a.current_position_id AND p.attempt_id = a.id WHERE a.game_id = ${gameId} AND a.owner_id = ${ownerId} AND a.deleted_at IS NULL AND p.owner_id = ${ownerId} AND p.deleted_at IS NULL`,
        ATTEMPT_SUMMARY
      )
    : sql<AttemptPosition>`SELECT * FROM puzzle_content_positions WHERE attempt_id = ${attemptId} AND owner_id = ${ownerId} AND deleted_at IS NULL`;
}

function siblingQuery(
  gameId: string,
  ownerId: string,
  attemptId: string | null
) {
  return attemptId === null
    ? sql<PositionHead>`SELECT id, owner_id, attempt_id FROM puzzle_content_positions WHERE id = ${''} AND owner_id = ${ownerId} AND deleted_at IS NULL`
    : sql<PositionHead>`SELECT p.id, p.owner_id, p.attempt_id, p.parent_id FROM puzzle_content_attempts a INNER JOIN puzzle_content_positions p ON p.id = a.current_position_id AND p.attempt_id = a.id WHERE a.game_id = ${gameId} AND a.owner_id = ${ownerId} AND a.deleted_at IS NULL AND p.owner_id = ${ownerId} AND p.deleted_at IS NULL AND a.id <> ${attemptId}`;
}

function positionFromHead(position: PositionHead): AttemptPosition {
  return {
    id: position.id,
    owner_id: position.owner_id,
    attempt_id: position.attempt_id,
    parent_id: position.parent_id ?? null,
    history: '',
    conflicted: false,
    deleted_at: null,
  };
}

function positionsWithHeads(
  open: readonly AttemptPosition[],
  heads: readonly PositionHead[]
): readonly AttemptPosition[] {
  if (!heads.length) return open;
  const seen = new Set(open.map((position) => position.id));
  return [
    ...open,
    ...heads.flatMap((position) =>
      seen.has(position.id) ? [] : [positionFromHead(position)]
    ),
  ];
}

export function useContentAttempts(
  gameId: Accessor<string>,
  openAttemptId: Accessor<string | null> = () => null
) {
  const myId = useMyId();
  const engine = useSyncEngine();
  const attempts = createQuery(
    () =>
      sql<ContentAttempt>`SELECT * FROM puzzle_content_attempts WHERE game_id = ${gameId()} AND owner_id = ${myId()} AND deleted_at IS NULL ORDER BY activity_order DESC, updated_at DESC, id DESC`
  );
  const positions = createQuery(() =>
    positionQuery(gameId(), myId(), openAttemptId())
  );
  const siblings = createQuery(() =>
    siblingQuery(gameId(), myId(), openAttemptId())
  );
  const completions = createQuery(
    () =>
      sql<ContentCompletion>`SELECT c.* FROM puzzle_content_completions c WHERE c.owner_id = ${myId()} AND c.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM puzzle_content_attempts a WHERE a.id = c.attempt_id AND a.owner_id = c.owner_id AND a.game_id <> ${gameId()})`
  );
  const summaries = useAttemptSummaries(
    positions.rows,
    () => openAttemptId() === null
  );
  const current = createMemo(() =>
    positionsWithHeads(summaries.rows(), siblings.rows())
  );
  const library = createMemo<AttemptLibrary>(() =>
    engine.paintReady()
      ? {
          attempts: attempts.rows(),
          positions: current(),
          completions: completions.rows(),
        }
      : EMPTY_LIBRARY
  );
  const isLoading = createMemo(
    () =>
      !engine.paintReady() ||
      attempts.isLoading() ||
      completions.isLoading() ||
      (openAttemptId() === null &&
        (positions.isLoading() || siblings.isLoading() || summaries.loading()))
  );
  return { library, isLoading };
}
