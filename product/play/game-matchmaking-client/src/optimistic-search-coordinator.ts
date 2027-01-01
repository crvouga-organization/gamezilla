import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import {
  findNewOpponentMutation,
  findOpponentMutation,
} from '@product/game-matchmaking-shared/find-opponent-mutation';
import {
  type PlayStakes,
  stakesOf,
} from '@product/game-matchmaking-shared/match-choice';
import { stopFindingOpponentMutation } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import type {
  ActiveSearchSession,
  OptimisticMatchmaking,
  OptimisticSearchRow,
  SearchSessionState,
} from './optimistic-matchmaking';

import {
  type CoordinatorQueue,
  displayedPendingFind,
  isSuperseded,
  type OptimisticCommandPort,
  type OptimisticReadPort,
  queueFor,
  type SearchGoal,
  type SearchingGoal,
  type StoppingGoal,
  withdrawPendingFind,
} from './optimistic-search-requests';

export type {
  OptimisticCommandPort,
  OptimisticReadPort,
} from './optimistic-search-requests';

function liveWaitingRaw(
  session: SearchSessionState,
  reads: OptimisticReadPort
): OptimisticSearchRow | null {
  const raw = reads.rawSearch();
  if (raw?.standing !== 'waiting') return null;
  return raw.search_id === session.lastStoppedId ? null : raw;
}

function liveActiveSession(
  active: ActiveSearchSession | null,
  reads: OptimisticReadPort
): ActiveSearchSession | null {
  if (active === null) return null;
  const raw = reads.rawSearch();
  if (raw !== null && raw.search_id === active.expectedSearchId) {
    return raw.standing === 'waiting' ? active : null;
  }
  return matchedNewGame(reads, active.previousGameId) ? null : active;
}

function finishSuperseded(goal: SearchGoal, clearFailure: boolean): void {
  if (clearFailure) goal.commands.clearError?.();
  goal.deferred.resolve();
}

function failGoal(
  optimistic: OptimisticMatchmaking,
  queue: CoordinatorQueue,
  goal: SearchGoal,
  error: unknown
): void {
  if (isSuperseded(queue, goal)) return finishSuperseded(goal, true);
  const session = optimistic.searchSession;
  const active = liveActiveSession(session.active, goal.reads);
  const raw = goal.reads.rawSearch();
  if (active !== null && liveWaitingRaw(session, goal.reads) === null) {
    optimistic.startSearch({
      ...active,
      replacedSearchId: session.lastStoppedId,
    });
  } else if (
    raw?.standing === 'waiting' &&
    raw.search_id === session.lastStoppedId
  ) {
    optimistic.stopSearch(raw.search_id);
  } else {
    optimistic.clearSearch(goal.token);
  }
  queue.desired = null;
  goal.deferred.reject(error);
}

function matchedNewGame(
  reads: OptimisticReadPort,
  previousGameId: string | null
): boolean {
  const game = reads.rawGame();
  return (
    game !== null && game.outcome === 'ongoing' && game.id !== previousGameId
  );
}

function stopTargetAfterRefresh(
  session: SearchSessionState,
  reads: OptimisticReadPort,
  tracked: ActiveSearchSession
): { readonly searchId: string | null } {
  const waiting = liveWaitingRaw(session, reads);
  if (
    (waiting !== null && waiting.search_id !== tracked.expectedSearchId) ||
    liveActiveSession(tracked, reads) === null
  ) {
    session.active = null;
    return { searchId: null };
  }
  return { searchId: tracked.expectedSearchId };
}

async function resolveStopTarget(
  session: SearchSessionState,
  queue: CoordinatorQueue,
  goal: SearchGoal
): Promise<'superseded' | { readonly searchId: string | null }> {
  const waiting = liveWaitingRaw(session, goal.reads);
  if (waiting !== null) {
    if (
      waiting.search_id !== goal.previousSearchId &&
      waiting.search_id !== session.active?.expectedSearchId
    ) {
      session.active = null;
      return { searchId: null };
    }
    return { searchId: waiting.search_id };
  }
  const tracked = liveActiveSession(session.active, goal.reads);
  if (tracked !== null) {
    await goal.commands.refresh();
    if (isSuperseded(queue, goal)) return 'superseded';
    return stopTargetAfterRefresh(session, goal.reads, tracked);
  }
  if (session.hadActivity) return { searchId: null };
  return { searchId: goal.reads.rawSearch()?.search_id ?? 'no-search' };
}

async function stopServerSearch(
  session: SearchSessionState,
  goal: SearchGoal,
  searchId: string
): Promise<void> {
  if (!goal.commands.online()) throw new Error('Offline');
  const active = session.active;
  if (
    active?.expectedSearchId === searchId &&
    goal.reads.rawSearch()?.search_id !== searchId &&
    goal.commands.withdrawPending
  ) {
    await goal.commands.withdrawPending(active.requestId, searchId);
  } else {
    await goal.commands.send(stopFindingOpponentMutation, {
      searchId,
      requestId: goal.commands.requestId(),
    });
  }
  session.hadActivity = true;
  session.active = null;
  session.lastStoppedId = searchId;
  if (goal.reads.rawSearch()?.standing === 'waiting') {
    await goal.commands.refresh();
  }
}

async function runStoppingStep(
  optimistic: OptimisticMatchmaking,
  queue: CoordinatorQueue,
  goal: StoppingGoal
): Promise<void> {
  const session = optimistic.searchSession;
  const resolved = await resolveStopTarget(session, queue, goal);
  if (resolved === 'superseded') return finishSuperseded(goal, false);
  if (resolved.searchId !== null) {
    await stopServerSearch(session, goal, resolved.searchId);
  }
  if (isSuperseded(queue, goal)) return finishSuperseded(goal, false);
  const stoppedSearchId = resolved.searchId ?? session.lastStoppedId;
  if (stoppedSearchId === null) optimistic.clearSearch(goal.token);
  else optimistic.finishSearchReconcile(goal.token, { stoppedSearchId });
  queue.desired = null;
  goal.deferred.resolve();
}

function asksTheSame(
  goal: SearchingGoal,
  search: {
    readonly time_control: string | null;
    readonly stakes?: string | null | undefined;
  }
): boolean {
  return (
    goal.mode === 'find' &&
    search.time_control === goal.ticket.timeControl &&
    stakesOf(search) === stakesOf(goal.ticket)
  );
}

async function stopMismatchedSearch(
  optimistic: OptimisticMatchmaking,
  queue: CoordinatorQueue,
  goal: SearchingGoal
): Promise<'proceed' | 'reuse' | 'superseded'> {
  const session = optimistic.searchSession;
  const resolved = await resolveStopTarget(session, queue, goal);
  if (resolved === 'superseded') return 'superseded';
  if (resolved.searchId === null) return 'proceed';
  const refreshed = liveWaitingRaw(session, goal.reads);
  if (refreshed !== null && asksTheSame(goal, refreshed)) return 'reuse';
  await stopServerSearch(session, goal, resolved.searchId);
  return isSuperseded(queue, goal) ? 'superseded' : 'proceed';
}

async function refreshStaleWaiting(
  queue: CoordinatorQueue,
  goal: SearchingGoal
): Promise<'proceed' | 'superseded'> {
  if (goal.reads.rawSearch()?.standing !== 'waiting') return 'proceed';
  await goal.commands.refresh();
  return isSuperseded(queue, goal) ? 'superseded' : 'proceed';
}

async function clearPriorSearchForBegin(
  optimistic: OptimisticMatchmaking,
  queue: CoordinatorQueue,
  goal: SearchingGoal
): Promise<'proceed' | 'reuse' | 'superseded'> {
  const session = optimistic.searchSession;
  const waiting = liveWaitingRaw(session, goal.reads);
  const tracked = liveActiveSession(session.active, goal.reads);
  if (waiting === null && tracked === null) {
    return refreshStaleWaiting(queue, goal);
  }
  const existing =
    waiting ??
    (tracked === null || tracked.unconfirmed
      ? null
      : { time_control: tracked.timeControl, stakes: tracked.stakes });
  if (existing !== null && asksTheSame(goal, existing)) return 'reuse';
  return stopMismatchedSearch(optimistic, queue, goal);
}

const stakesArg = (stakes: PlayStakes | undefined) =>
  stakes === undefined ? {} : { stakes };

const spaceArg = (spaceId: string | undefined) =>
  spaceId === undefined || spaceId.length === 0 ? {} : { spaceId };

async function sendStartMutation(goal: SearchingGoal): Promise<void> {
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

function searchReplaced(
  session: SearchSessionState,
  goal: SearchingGoal
): boolean {
  const current = goal.reads.rawSearch();
  return (
    liveWaitingRaw(session, goal.reads) !== null ||
    matchedNewGame(goal.reads, goal.ticket.previousGameId) ||
    (current?.standing === 'matched' &&
      current.search_id !== goal.previousSearchId)
  );
}

async function runSearchingStep(
  optimistic: OptimisticMatchmaking,
  queue: CoordinatorQueue,
  goal: SearchingGoal
): Promise<void> {
  const session = optimistic.searchSession;
  session.hadActivity = true;
  const preparation = await clearPriorSearchForBegin(optimistic, queue, goal);
  if (preparation === 'superseded') return finishSuperseded(goal, false);
  if (preparation === 'proceed' && searchReplaced(session, goal)) {
    if (isSuperseded(queue, goal)) return finishSuperseded(goal, false);
    session.active = null;
    optimistic.clearSearch(goal.token);
    queue.desired = null;
    goal.deferred.resolve();
    return;
  }
  if (preparation === 'proceed') {
    if (!goal.commands.online()) throw new Error('Offline');
    try {
      await sendStartMutation(goal);
    } catch (error) {
      if (goal.withdrawal !== undefined)
        session.active = { ...goal.ticket, unconfirmed: true };
      throw error;
    }
    session.active = goal.ticket;
  }
  if (isSuperseded(queue, goal)) return finishSuperseded(goal, false);
  optimistic.finishSearchReconcile(goal.token, {
    replacedSearchId: session.lastStoppedId,
  });
  queue.desired = null;
  goal.deferred.resolve();
}

async function reconcileSearchGoal(
  optimistic: OptimisticMatchmaking,
  queue: CoordinatorQueue,
  goal: SearchGoal
): Promise<void> {
  if (queue.running !== null) await queue.running;
  if (queue.desired !== goal) return;
  const released = Promise.withResolvers<void>();
  queue.running = released.promise;
  queue.inFlight = goal;
  try {
    if (goal.kind === 'searching') {
      await runSearchingStep(optimistic, queue, goal);
    } else {
      await runStoppingStep(optimistic, queue, goal);
    }
  } catch (error) {
    failGoal(optimistic, queue, goal, error);
  } finally {
    if (goal.kind === 'searching' && goal.withdrawal !== undefined) {
      const result = await goal.withdrawal;
      const pending = queue.desired;
      if (result.ok) {
        optimistic.searchSession.active = null;
        optimistic.searchSession.lastStoppedId = goal.ticket.expectedSearchId;
      } else if (pending?.kind === 'stopping') {
        failGoal(optimistic, queue, pending, result.error);
      }
    }
    queue.inFlight = null;
    queue.running = null;
    released.resolve();
  }
}

function enqueueSearchGoal(
  optimistic: OptimisticMatchmaking,
  goal: SearchGoal
): Promise<void> {
  const queue = queueFor(optimistic);
  const previous = queue.desired;
  queue.desired = goal;
  withdrawPendingFind(queue, goal);
  if (previous !== null && queue.inFlight !== previous) {
    previous.deferred.resolve();
  }
  void reconcileSearchGoal(optimistic, queue, goal);
  return goal.deferred.promise;
}

function replacedSearchIdForBegin(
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

function enqueueFind(
  optimistic: OptimisticMatchmaking,
  reads: OptimisticReadPort,
  commands: OptimisticCommandPort,
  input: {
    readonly mode: SearchingGoal['mode'];
    readonly requestId: string;
    readonly retries?: AbortController | undefined;
    readonly timeControl: string;
    readonly stakes?: PlayStakes | undefined;
    readonly previousGameId: string | null;
  }
) {
  const { mode, retries, ...search } = input;
  const start = { ...search, joinedAtMs: commands.now() };
  const ticket = {
    ...start,
    expectedSearchId: opponentSearchId(reads.myId(), input.requestId),
  };
  const token = optimistic.startSearch({
    ...start,
    replacedSearchId: replacedSearchIdForBegin(optimistic, reads),
    reconciling: true,
  });
  return enqueueSearchGoal(optimistic, {
    kind: 'searching',
    retries: retries ?? new AbortController(),
    token,
    mode,
    ticket,
    previousSearchId: reads.rawSearch()?.search_id ?? null,
    reads,
    commands,
    deferred: Promise.withResolvers<void>(),
  });
}

export async function runOptimisticBegin(
  reads: OptimisticReadPort,
  commands: OptimisticCommandPort,
  input: {
    readonly timeControl: string;
    readonly stakes?: PlayStakes | undefined;
    readonly requestId: string;
    readonly retries?: AbortController | undefined;
  }
): Promise<void> {
  if (input.retries?.signal.aborted) throw new Error('Search interrupted.');
  const optimistic = commands.optimistic;
  if (optimistic === undefined || !commands.online()) {
    await commands.send(
      findOpponentMutation,
      {
        ...spaceArg(commands.spaceId()),
        timeControl: input.timeControl,
        requestId: input.requestId,
        ...stakesArg(input.stakes),
      },
      input.retries?.signal
    );
    return;
  }
  await enqueueFind(optimistic, reads, commands, {
    ...input,
    mode: 'find',
    previousGameId: reads.rawGame()?.id ?? null,
  });
}

export async function runOptimisticStop(
  reads: OptimisticReadPort,
  commands: OptimisticCommandPort
): Promise<void> {
  const optimistic = commands.optimistic;
  const raw = reads.rawSearch();
  const pending = optimistic && displayedPendingFind(optimistic);
  if (optimistic === undefined || !commands.online()) {
    await commands.send(stopFindingOpponentMutation, {
      searchId: pending?.expectedSearchId ?? raw?.search_id ?? 'no-search',
      ...(pending && { pendingFind: pending.requestId }),
      requestId: commands.requestId(),
    });
    return;
  }
  const waiting = liveWaitingRaw(optimistic.searchSession, reads);
  const stoppedSearchId =
    pending?.expectedSearchId ??
    waiting?.search_id ??
    optimistic.searchSession.active?.expectedSearchId ??
    null;
  const token = optimistic.stopSearch(stoppedSearchId, { reconciling: true });
  await enqueueSearchGoal(optimistic, {
    kind: 'stopping',
    previousSearchId: stoppedSearchId,
    token,
    reads,
    commands,
    deferred: Promise.withResolvers<void>(),
  });
}

export async function runOptimisticNewOpponent(
  reads: OptimisticReadPort,
  commands: OptimisticCommandPort,
  retries?: AbortController
): Promise<void> {
  if (retries?.signal.aborted) throw new Error('Search interrupted.');
  const raw = reads.rawGame();
  const requestId = commands.requestId();
  const stakes = stakesOf(raw);
  const optimistic = commands.optimistic;
  if (
    optimistic === undefined ||
    !commands.online() ||
    raw === null ||
    raw.time_control === null
  ) {
    await commands.send(
      findNewOpponentMutation,
      {
        ...spaceArg(commands.spaceId()),
        gameId: raw?.id ?? 'no-game',
        requestId,
        stakes,
      },
      retries?.signal
    );
    return;
  }
  await enqueueFind(optimistic, reads, commands, {
    mode: 'new-opponent',
    retries,
    requestId,
    timeControl: raw.time_control,
    stakes,
    previousGameId: raw.id,
  });
}
