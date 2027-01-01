import type { Message } from '@platform/message-shared/message';
import type {
  CommandReceipt,
  RoomStatus,
} from '@platform/room-client/room-client';
import type { RoomState } from '@platform/room-shared/types';
import type { Mutation } from '@platform/sync-engine-shared/mutations-types';
import {
  findNewOpponentMutation,
  findOpponentMutation,
} from '@product/game-matchmaking-shared/find-opponent-mutation';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import type { PlayStakes } from '@product/game-matchmaking-shared/match-choice';
import { stopFindingOpponentMutation } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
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
  readonly withdrawConfirmed?: (searchId: string) => Promise<boolean>;
  readonly spaceId: () => string | undefined;
  readonly requestId: () => string;
  readonly online: () => boolean;
  readonly now: () => number;
  readonly refresh: () => Promise<void>;
  readonly clearError?: (() => void) | undefined;
  readonly reportRefusal?:
    | ((message: string, gameId: string) => void)
    | undefined;
  readonly control?:
    | (() => Promise<{
        readonly spaceId?: string | undefined;
        readonly spaceControl?: {
          readonly clientId: string;
          readonly token: string;
        };
      }>)
    | undefined;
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
  readonly deferred: PromiseWithResolvers<void>;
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

const queues = new WeakMap<OptimisticMatchmaking, CoordinatorQueue>();

export function queueFor(optimistic: OptimisticMatchmaking): CoordinatorQueue {
  const existing = queues.get(optimistic);
  if (existing !== undefined) return existing;
  const created: CoordinatorQueue = {
    desired: null,
    inFlight: null,
    running: null,
  };
  queues.set(optimistic, created);
  return created;
}

export function isSuperseded(
  queue: CoordinatorQueue,
  goal: SearchGoal
): boolean {
  return queue.desired !== null && queue.desired.token !== goal.token;
}

export function displayedPendingFind(optimistic: OptimisticMatchmaking) {
  const displayed = optimistic.search();
  const goal = queueFor(optimistic).desired;
  if (
    displayed?.kind === 'searching' &&
    goal?.kind === 'searching' &&
    goal.token === displayed.token
  )
    return goal.ticket;
  return undefined;
}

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

export function replacedSearchIdForBegin(
  optimistic: OptimisticMatchmaking,
  reads: OptimisticReadPort
): string | null {
  const current = optimistic.search();
  if (current?.kind === 'stopping' && current.stoppedSearchId !== null) {
    return current.stoppedSearchId;
  }
  if (optimistic.searchSession.lastStoppedId !== null) {
    return optimistic.searchSession.lastStoppedId;
  }
  const raw = reads.rawSearch();
  return raw?.standing === 'waiting' && queueFor(optimistic).running !== null
    ? raw.search_id
    : null;
}

export async function sendStopMutation(
  goal: SearchGoal,
  searchId: string,
  active: ActiveSearchSession | null
) {
  const { commands, reads } = goal;
  if (!commands.online()) throw new Error('Offline');
  const row = reads.rawSearch();
  if (
    active?.expectedSearchId === searchId &&
    row?.search_id !== searchId &&
    commands.withdrawPending
  )
    return commands.withdrawPending(active.requestId, searchId);
  if (
    goal.kind === 'stopping' &&
    row?.standing === 'waiting' &&
    row.search_id === searchId &&
    commands.withdrawConfirmed &&
    (await commands.withdrawConfirmed(searchId))
  )
    return;
  await commands.send(stopFindingOpponentMutation, {
    searchId,
    requestId: commands.requestId(),
  });
}

export async function sendStartMutation(goal: SearchingGoal): Promise<void> {
  if (goal.mode === 'new-opponent') {
    await goal.commands.send(
      findNewOpponentMutation,
      {
        ...spaceArg(goal.commands.spaceId()),
        gameId: goal.ticket.previousGameId ?? 'no-game',
        requestId: goal.ticket.requestId,
        ...stakesArg(goal.ticket.stakes),
      },
      goal.retries.signal
    );
    return;
  }
  await goal.commands.send(
    findOpponentMutation,
    {
      ...spaceArg(goal.commands.spaceId()),
      timeControl: goal.ticket.timeControl,
      requestId: goal.ticket.requestId,
      ...stakesArg(goal.ticket.stakes),
    },
    goal.retries.signal
  );
}

export const stakesArg = (stakes: PlayStakes | undefined) =>
  stakes === undefined ? {} : { stakes };

export const spaceArg = (spaceId: string | undefined) =>
  spaceId === undefined || spaceId.length === 0 ? {} : { spaceId };
