import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  createQuery,
  useMutationOutcome,
} from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { MutateResult } from '@platform/sync-engine-shared/mutations-types';
import { liveSession } from '@product/observatory-shared/live-session-query';
import { watchLiveSession } from '@product/observatory-shared/observatory-operations';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import type { LiveWatchState } from './live-watch-screen-view';
import { liveWatchState, type WatchAttempt } from './live-watch-state';
import { observedRead } from './observed-read';

export type LiveWatch = {
  readonly state: Accessor<LiveWatchState>;
  readonly retry: () => Promise<unknown>;
};

function useWatchRequests(sessionId: Accessor<string>) {
  const { mutate } = useMutationClient();
  const [last, setLast] = createSignal<MutateResult | null>(null);
  const outcome = useMutationOutcome(watchLiveSession, () => {
    const result = last();
    return result?.ok === true ? { mutationId: result.mutationId } : {};
  });
  const attempt = createMemo<WatchAttempt>(() => {
    const result = last();
    if (result === null) return 'none';
    if (!result.ok) return 'refused';
    const phase = outcome()?.phase;
    return phase === 'rejected' || phase === 'unresolved'
      ? 'refused'
      : 'working';
  });
  const request = async (): Promise<void> => {
    setLast(await mutate(watchLiveSession, { sessionId: sessionId() }));
  };
  return { attempt, request };
}

export function useLiveWatch(sessionId: Accessor<string>): LiveWatch {
  const engine = useSyncEngine();
  const session = createQuery(liveSession, () => ({ sessionId: sessionId() }));
  const requests = useWatchRequests(sessionId);
  let lastUsername: string | null = null;
  const state = createMemo<LiveWatchState>(() => {
    const next = liveWatchState({
      read: observedRead(session()),
      attempt: requests.attempt(),
      lastUsername,
    });
    if (next.kind === 'watching') lastUsername = next.entry.username;
    return next;
  });
  createSteadyEffect(sessionId, () => void requests.request());
  return {
    state,
    retry: () => Promise.all([requests.request(), engine.refreshQueries()]),
  };
}
