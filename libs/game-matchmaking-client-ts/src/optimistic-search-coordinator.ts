import { opponentSearchId } from '@libs/game-matchmaking-search-shared-ts/search-config';
import { findNewOpponentMutation } from '@libs/game-matchmaking-shared-ts/find-new-opponent-mutation';
import { findOpponentMutation } from '@libs/game-matchmaking-shared-ts/find-opponent-mutation';
import { stopFindingOpponentMutation } from '@libs/game-matchmaking-shared-ts/stop-finding-opponent-mutation';
import type {
  ActiveSearchSession,
  OptimisticMatchmaking,
  OptimisticSearchRow,
  SearchSessionState,
} from './optimistic-matchmaking';

import {
  type CoordinatorQueue,
  type OptimisticCommandPort,
  type OptimisticReadPort,
  type SearchGoal,
  type SearchingGoal,
  type StoppingGoal,
  withdrawPendingFind,
} from './optimistic-search-requests';

export type {
  OptimisticCommandPort,
  OptimisticReadPort,
} from './optimistic-search-requests';

const queues = new WeakMap<OptimisticMatchmaking, CoordinatorQueue>();
const unconfirmedTickets = new WeakSet<ActiveSearchSession>();

function queueFor(optimistic: OptimisticMatchmaking): CoordinatorQueue {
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

function isSuperseded(queue: CoordinatorQueue, goal: SearchGoal): boolean {
  return queue.desired !== null && queue.desired.token !== goal.token;
}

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
  const game = reads.rawGame();
  if (
    game !== null &&
    game.outcome === 'ongoing' &&
    game.id !== active.previousGameId
  ) {
    return null;
  }
  return active;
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
  if (goal.mode === 'find' && refreshed?.time_control === goal.timeControl)
    return 'reuse';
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
  const existingControl =
    waiting?.time_control ??
    (tracked && !unconfirmedTickets.has(tracked) ? tracked.timeControl : null);
  if (goal.mode === 'find' && existingControl === goal.timeControl) {
    return 'reuse';
  }
  return stopMismatchedSearch(optimistic, queue, goal);
}

async function sendStartMutation(goal: SearchingGoal): Promise<void> {
  if (goal.mode === 'new-opponent') {
    await goal.commands.send(
      findNewOpponentMutation,
      {
        spaceId: goal.commands.spaceId(),
        gameId: goal.gameId ?? 'no-game',
        requestId: goal.requestId,
      },
      goal.retries.signal
    );
    return;
  }
  await goal.commands.send(
    findOpponentMutation,
    {
      spaceId: goal.commands.spaceId(),
      timeControl: goal.timeControl,
      requestId: goal.requestId,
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
    matchedNewGame(goal.reads, goal.previousGameId) ||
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
    const ticket = {
      requestId: goal.requestId,
      joinedAtMs: goal.joinedAtMs,
      expectedSearchId: opponentSearchId(goal.reads.myId(), goal.requestId),
      timeControl: goal.timeControl,
      previousGameId: goal.previousGameId,
    };
    try {
      await sendStartMutation(goal);
    } catch (error) {
      if (goal.withdrawal !== undefined) {
        unconfirmedTickets.add(ticket);
        session.active = ticket;
      }
      throw error;
    }
    session.active = ticket;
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
        optimistic.searchSession.lastStoppedId = opponentSearchId(
          goal.reads.myId(),
          goal.requestId
        );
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

export async function runOptimisticBegin(
  reads: OptimisticReadPort,
  commands: OptimisticCommandPort,
  input: { readonly timeControl: string; readonly requestId: string }
): Promise<void> {
  const optimistic = commands.optimistic;
  if (optimistic === undefined || !commands.online()) {
    await commands.send(findOpponentMutation, {
      spaceId: commands.spaceId(),
      timeControl: input.timeControl,
      requestId: input.requestId,
    });
    return;
  }
  const previousGameId = reads.rawGame()?.id ?? null;
  const joinedAtMs = commands.now();
  const token = optimistic.startSearch({
    requestId: input.requestId,
    timeControl: input.timeControl,
    joinedAtMs,
    previousGameId,
    replacedSearchId: replacedSearchIdForBegin(optimistic, reads),
    reconciling: true,
  });
  await enqueueSearchGoal(optimistic, {
    kind: 'searching',
    retries: new AbortController(),
    joinedAtMs,
    token,
    mode: 'find',
    previousSearchId: reads.rawSearch()?.search_id ?? null,
    timeControl: input.timeControl,
    gameId: null,
    requestId: input.requestId,
    previousGameId,
    reads,
    commands,
    deferred: Promise.withResolvers<void>(),
  });
}

export async function runOptimisticStop(
  reads: OptimisticReadPort,
  commands: OptimisticCommandPort
): Promise<void> {
  const optimistic = commands.optimistic;
  const raw = reads.rawSearch();
  if (optimistic === undefined || !commands.online()) {
    await commands.send(stopFindingOpponentMutation, {
      searchId: raw?.search_id ?? 'no-search',
      requestId: commands.requestId(),
    });
    return;
  }
  const waiting = liveWaitingRaw(optimistic.searchSession, reads);
  const stoppedSearchId =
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
  commands: OptimisticCommandPort
): Promise<void> {
  const raw = reads.rawGame();
  const requestId = commands.requestId();
  const optimistic = commands.optimistic;
  if (
    optimistic === undefined ||
    !commands.online() ||
    raw === null ||
    raw.time_control === null
  ) {
    await commands.send(findNewOpponentMutation, {
      spaceId: commands.spaceId(),
      gameId: raw?.id ?? 'no-game',
      requestId,
    });
    return;
  }
  const joinedAtMs = commands.now();
  const token = optimistic.startSearch({
    requestId,
    timeControl: raw.time_control,
    joinedAtMs,
    previousGameId: raw.id,
    replacedSearchId: replacedSearchIdForBegin(optimistic, reads),
    reconciling: true,
  });
  await enqueueSearchGoal(optimistic, {
    kind: 'searching',
    retries: new AbortController(),
    joinedAtMs,
    token,
    mode: 'new-opponent',
    previousSearchId: reads.rawSearch()?.search_id ?? null,
    timeControl: raw.time_control,
    gameId: raw.id,
    requestId,
    previousGameId: raw.id,
    reads,
    commands,
    deferred: Promise.withResolvers<void>(),
  });
}
