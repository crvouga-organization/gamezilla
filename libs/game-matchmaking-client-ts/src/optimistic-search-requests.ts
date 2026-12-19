import { opponentSearchId } from '@libs/game-matchmaking-search-shared-ts/search-config';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import type { Mutation } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type {
  OptimisticMatchmaking,
  OptimisticSearchRow,
} from './optimistic-matchmaking';
export type OptimisticCommandPort = {
  readonly send: <A>(
    mutation: Mutation<A>,
    args: A,
    retryWhile?: AbortSignal
  ) => Promise<void>;
  readonly withdrawPending?: (
    pendingFind: string,
    searchId: string
  ) => Promise<void>;
  readonly spaceId: () => string;
  readonly requestId: () => string;
  readonly online: () => boolean;
  readonly now: () => number;
  readonly refresh: () => Promise<void>;
  readonly clearError?: (() => void) | undefined;
  readonly optimistic: OptimisticMatchmaking | undefined;
};

export type OptimisticReadPort = {
  readonly myId: () => string;
  readonly rawGame: () => MultiplayerGame | null;
  readonly rawSearch: () => OptimisticSearchRow | null;
};

export type SearchingGoal = {
  readonly kind: 'searching';
  readonly retries: AbortController;
  withdrawal?: Promise<{ ok: true } | { ok: false; error: unknown }>;
  readonly token: number;
  readonly joinedAtMs: number;
  readonly mode: 'find' | 'new-opponent';
  readonly timeControl: string;
  readonly gameId: string | null;
  readonly requestId: string;
  readonly previousGameId: string | null;
  readonly previousSearchId: string | null;
  readonly reads: OptimisticReadPort;
  readonly commands: OptimisticCommandPort;
  readonly deferred: PromiseWithResolvers<void>;
};

export type StoppingGoal = {
  readonly kind: 'stopping';
  readonly previousSearchId: string | null;
  readonly token: number;
  readonly reads: OptimisticReadPort;
  readonly commands: OptimisticCommandPort;
  readonly deferred: PromiseWithResolvers<void>;
};

export type SearchGoal = SearchingGoal | StoppingGoal;

export type CoordinatorQueue = {
  desired: SearchGoal | null;
  inFlight: SearchGoal | null;
  running: Promise<void> | null;
};

export function withdrawPendingFind(queue: CoordinatorQueue, goal: SearchGoal) {
  const find = queue.inFlight;
  if (
    goal.kind !== 'stopping' ||
    find?.kind !== 'searching' ||
    find.retries.signal.aborted
  )
    return;
  const target = opponentSearchId(find.reads.myId(), find.requestId);
  if (goal.previousSearchId !== null && goal.previousSearchId !== target)
    return;
  find.retries.abort();
  if (goal.commands.withdrawPending) {
    find.withdrawal = goal.commands
      .withdrawPending(find.requestId, target)
      .then(
        () => ({ ok: true as const }),
        (error: unknown) => ({ ok: false as const, error })
      );
  }
}
