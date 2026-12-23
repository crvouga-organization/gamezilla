import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import type { Message } from '@pkgs/message-shared-ts/message';
import type {
  CommandReceipt,
  RoomStatus,
} from '@pkgs/room-root-client-ts/room-client';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import type { Mutation } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type {
  ActiveSearchSession,
  OptimisticMatchmaking,
  OptimisticSearchRow,
} from './optimistic-matchmaking';

export type MatchRoomMovePort = {
  readonly status: { readonly read: () => RoomStatus };
  readonly state: { readonly read: () => RoomState };
  readonly command: (payload: Message) => CommandReceipt;
};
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
  readonly room?: (() => MatchRoomMovePort | null) | undefined;
  readonly optimistic: OptimisticMatchmaking | undefined;
};

export type OptimisticReadPort = {
  readonly myId: () => string;
  readonly rawGame: () => MultiplayerGame | null;
  readonly rawSearch: () => OptimisticSearchRow | null;
};

type Goal = {
  readonly token: number;
  readonly previousSearchId: string | null;
  readonly reads: OptimisticReadPort;
  readonly commands: OptimisticCommandPort;
  readonly deferred: PromiseWithResolvers<undefined>;
};

export type SearchingGoal = Goal & {
  readonly kind: 'searching';
  readonly mode: 'find' | 'new-opponent';
  readonly ticket: ActiveSearchSession;
  readonly retries: AbortController;
  withdrawal?: Promise<{ ok: true } | { ok: false; error: unknown }>;
};

export type StoppingGoal = Goal & { readonly kind: 'stopping' };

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
  const { requestId, expectedSearchId: target } = find.ticket;
  if (goal.previousSearchId !== null && goal.previousSearchId !== target)
    return;
  find.retries.abort();
  if (goal.commands.withdrawPending) {
    find.withdrawal = goal.commands.withdrawPending(requestId, target).then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error })
    );
  }
}
