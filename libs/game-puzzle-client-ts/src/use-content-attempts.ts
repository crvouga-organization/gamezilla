import { useMyId } from '@libs/auth-client-ts/use-current-user';
import type { AttemptLibrary } from '@libs/game-puzzle-shared-ts/attempt-library';
import type {
  AttemptPosition,
  ContentAttempt,
  ContentCompletion,
} from '@libs/game-puzzle-shared-ts/attempt-types';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { type Accessor, createMemo } from 'solid-js';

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
    ? sql<AttemptPosition>`SELECT p.* FROM puzzle_content_attempts a INNER JOIN puzzle_content_positions p ON p.id = a.current_position_id WHERE a.game_id = ${gameId} AND a.owner_id = ${ownerId} AND a.deleted_at IS NULL AND p.owner_id = ${ownerId} AND p.deleted_at IS NULL`
    : sql<AttemptPosition>`SELECT * FROM puzzle_content_positions WHERE attempt_id = ${attemptId} AND owner_id = ${ownerId} AND deleted_at IS NULL`;
}

function siblingQuery(
  gameId: string,
  ownerId: string,
  attemptId: string | null
) {
  return attemptId === null
    ? sql<PositionHead>`SELECT id, owner_id, attempt_id FROM puzzle_content_positions WHERE id = ${''} AND owner_id = ${ownerId} AND deleted_at IS NULL`
    : sql<PositionHead>`SELECT p.id, p.owner_id, p.attempt_id, p.parent_id FROM puzzle_content_attempts a INNER JOIN puzzle_content_positions p ON p.id = a.current_position_id WHERE a.game_id = ${gameId} AND a.owner_id = ${ownerId} AND a.deleted_at IS NULL AND p.deleted_at IS NULL AND a.id <> ${attemptId}`;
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
      sql<ContentCompletion>`SELECT * FROM puzzle_content_completions WHERE owner_id = ${myId()} AND deleted_at IS NULL`
  );
  const library = createMemo<AttemptLibrary>(() =>
    engine.paintReady()
      ? {
          attempts: attempts.rows(),
          positions: positionsWithHeads(positions.rows(), siblings.rows()),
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
        (positions.isLoading() || siblings.isLoading()))
  );
  return { library, isLoading };
}
