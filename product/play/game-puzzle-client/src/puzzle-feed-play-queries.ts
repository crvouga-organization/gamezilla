import { createSteadyEffect } from '@platform/clock-client/steady';
import sql, { empty } from '@platform/sql-shared/sql';
import {
  createMappedQuery,
  createQuery,
} from '@platform/sync-engine-client/create-query';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  PUZZLE_INTERACTION_KIND,
  type PuzzleInteractionKind,
  type PuzzleInteractionRow,
} from '@product/game-puzzle-shared/interaction-entities';
import {
  newestPuzzleInteractions,
  PUZZLE_FEED_INTERACTION_LIMIT,
} from '@product/game-puzzle-shared/interactions-query';
import { puzzleNamespaceCondition } from '@product/game-puzzle-shared/puzzle-namespace';
import { puzzleOutcomeId } from '@product/game-puzzle-shared/rating-event';
import { type Accessor, createMemo, merge, untrack } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';

export function readStringArray(raw: unknown): readonly string[] {
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      return [];
    }
  }
  if (Array.isArray(raw)) {
    return raw.filter((x): x is string => typeof x === 'string');
  }
  return [];
}

function readNullableBoolean(raw: unknown): boolean | null {
  if (raw === true || raw === false) return raw;
  if (raw === 1) return true;
  if (raw === 0) return false;
  return null;
}

type InteractionSqlRow = {
  readonly activity_order: number | null;
  readonly puzzle_id: string;
  readonly kind: string;
  readonly solve_idx: number;
  readonly uci: string | null;
  readonly correct: unknown;
  readonly puzzle_rating: number;
  readonly at: string;
};

function interactionKindOf(raw: string): PuzzleInteractionKind {
  const known = Object.values(PUZZLE_INTERACTION_KIND).find(
    (kind) => kind === raw
  );
  return known ?? PUZZLE_INTERACTION_KIND.started;
}

function interactionRowFromSql(row: InteractionSqlRow): PuzzleInteractionRow {
  return {
    activityOrder: row.activity_order ?? undefined,
    puzzleId: row.puzzle_id,
    kind: interactionKindOf(row.kind),
    solveIdx: row.solve_idx,
    uci: row.uci,
    correct: readNullableBoolean(row.correct),
    puzzleRating: row.puzzle_rating,
    at: row.at,
  };
}

type PuzzleEntityRow = {
  readonly fen: string | null;
  readonly moves: string | null;
  readonly rating: number | null;
  readonly rating_deviation: number | null;
  readonly themes: unknown;
};

const PUZZLE_BY_ID_QUERY_NAME = 'chessPuzzleById';

export type PuzzleEntityView = {
  fen: string;
  movesStr: string;
  rating: number;
  ratingDeviation: number;
  themes: readonly string[];
  isLoading: boolean;
};

function puzzleEntityView(
  row: Accessor<PuzzleEntityRow | null>,
  isLoading: Accessor<boolean>
): PuzzleEntityView {
  return {
    get isLoading() {
      return isLoading();
    },
    get fen() {
      return row()?.fen ?? '';
    },
    get movesStr() {
      return row()?.moves ?? '';
    },
    get rating() {
      return row()?.rating ?? 0;
    },
    get ratingDeviation() {
      return row()?.rating_deviation ?? 0;
    },
    get themes() {
      return readStringArray(row()?.themes);
    },
  };
}

function useHydratePuzzleById(
  puzzleId: Accessor<string>,
  row: Accessor<PuzzleEntityRow | null>,
  isLoading: Accessor<boolean>
): void {
  const sync = useSyncEngineInstance();
  createSteadyEffect(
    () => (isLoading() ? '' : puzzleId()),
    (id) => {
      if (id.length === 0 || untrack(row) !== null) return;
      const handle = sync.subscribeQueries([
        { name: PUZZLE_BY_ID_QUERY_NAME, params: { id } },
      ]);
      return () => handle.unsubscribe();
    }
  );
}

export function usePuzzleEntity(puzzleId: Accessor<string>): PuzzleEntityView {
  const { rows, isLoading } = createQuery(
    () => sql<PuzzleEntityRow>`
    SELECT fen, moves, rating, rating_deviation, themes
    FROM chess_puzzles
    WHERE id = ${puzzleId()}
      AND deleted_at IS NULL
  `
  );
  const row = (): PuzzleEntityRow | null => rows()[0] ?? null;
  useHydratePuzzleById(puzzleId, row, isLoading);
  return puzzleEntityView(row, isLoading);
}

export function useReviewPuzzleEntity(
  puzzleId: Accessor<string>
): PuzzleEntityView {
  const { rows, isLoading } = createQuery(
    () => sql<PuzzleEntityRow>`
    SELECT fen, moves, rating, rating_deviation, themes
    FROM chess_puzzles
    WHERE id = ${puzzleId()}
  `
  );
  const row = (): PuzzleEntityRow | null => rows()[0] ?? null;
  useHydratePuzzleById(puzzleId, row, isLoading);
  return puzzleEntityView(row, isLoading);
}

export function usePuzzleInteractions(puzzleId: Accessor<string>): {
  rows: Accessor<PuzzleInteractionRow[]>;
  ready: Accessor<boolean>;
} {
  const myId = useMyId();
  const query = () => sql<InteractionSqlRow>`
      SELECT
        id,
        activity_order,
        puzzle_id,
        kind,
        solve_idx,
        uci,
        correct,
        puzzle_rating,
        "at"
      FROM chess_puzzle_interactions
      WHERE owner_id = ${myId()}
        AND puzzle_id = ${puzzleId()}
      ORDER BY ${newestPuzzleInteractions}, id DESC
      LIMIT ${PUZZLE_FEED_INTERACTION_LIMIT}
    `;
  const { rows, isLoading } = createMappedQuery(query, interactionRowFromSql);
  return {
    rows: createMemo(() => rows().toReversed()),
    ready: createMemo(() => myId().length > 0 && !isLoading()),
  };
}

export function usePuzzleOutcomeAwaited(
  attemptKey: Accessor<string | null>
): Accessor<boolean> {
  const myId = useMyId();
  const { rows, isLoading } = createQuery(
    () => sql<{ readonly id: string }>`
      SELECT id FROM chess_puzzle_interactions
      WHERE id = ${puzzleOutcomeId(myId(), attemptKey() ?? '')}
    `
  );
  return createMemo(() => !isLoading() && rows().length === 0);
}

type InteractionHistory = {
  readonly rows: Accessor<readonly PuzzleInteractionRow[]>;
  readonly isLoading: Accessor<boolean>;
};

const { solved, failed, abandoned } = PUZZLE_INTERACTION_KIND;

function useInteractionHistory(
  ownerId: Accessor<string>,
  kinds: 'every' | 'outcome'
): InteractionHistory {
  const { namespace } = usePuzzleGame();
  const query = () => sql<InteractionSqlRow>`
      SELECT
        id,
        activity_order,
        puzzle_id,
        kind,
        solve_idx,
        uci,
        correct,
        puzzle_rating,
        "at"
      FROM chess_puzzle_interactions
      WHERE owner_id = ${ownerId()}
        AND ${puzzleNamespaceCondition(namespace, 'puzzle_id')}
        ${kinds === 'outcome' ? sql<void>`AND kind IN (${solved}, ${failed}, ${abandoned})` : empty}
      ORDER BY ${newestPuzzleInteractions}, id ASC
      LIMIT ${PUZZLE_FEED_INTERACTION_LIMIT}
    `;
  const { rows, isLoading } = createMappedQuery(query, interactionRowFromSql);
  return {
    rows,
    isLoading: createMemo(() => ownerId().length > 0 && isLoading()),
  };
}

export function usePuzzleAllInteractions(): InteractionHistory {
  return useInteractionHistory(useMyId(), 'every');
}

export function usePuzzleOutcomes(
  wanted: Accessor<boolean>
): InteractionHistory {
  const myId = useMyId();
  return useInteractionHistory(() => (wanted() ? myId() : ''), 'outcome');
}

export function usePuzzleEntityAndInteractions(puzzleId: Accessor<string>): {
  fen: string;
  movesStr: string;
  rating: number;
  ratingDeviation: number;
  themes: readonly string[];
  isLoading: boolean;
  interactions: PuzzleInteractionRow[];
  interactionsReady: boolean;
} {
  const base = usePuzzleEntity(puzzleId);
  const interactions = usePuzzleInteractions(puzzleId);
  return merge(base, {
    get interactions() {
      return interactions.rows();
    },
    get interactionsReady() {
      return interactions.ready();
    },
  });
}
