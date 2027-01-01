import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useAppLifecycle } from '@platform/device-client/solid';
import { useKv } from '@platform/kv-client/solid';
import { isPlainRecord } from '@platform/message-shared/message';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { MutationArgs } from '@platform/sync-engine-shared/mutations-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import { raceUntilAborted } from '@platform/sync-engine-snapshots-client/race-until-aborted';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { useCreateId } from '@platform/uuid-client/solid';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { useMyDeviceId, useMyId } from '@product/auth-client/use-current-user';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import {
  findNewOpponentMutation,
  findOpponentMutation,
} from '@product/game-matchmaking-shared/find-opponent-mutation';
import { preparedOpponentSearchMutation as prepared } from '@product/game-matchmaking-shared/prepared-opponent-search';
import { stopFindingOpponentMutation } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import { createMemo, createSignal, onCleanup, untrack } from 'solid-js';
import {
  type ConfirmedStop,
  withdrawConfirmedSearch,
} from './confirmed-search-withdrawal';
import { liveSearchPreparation } from './live-search-preparation';
import {
  type SearchDevice,
  searchActivationLog,
} from './pending-search-activation';
import { sendWithDeviceControl } from './send-from-this-device';
import { useSearchWithdrawal } from './use-search-withdrawal';

export function startsOpponentSearch(name: string) {
  return (
    name === findOpponentMutation.name || name === findNewOpponentMutation.name
  );
}

export function useSearchDevice(): SearchDevice {
  const lifecycle = useAppLifecycle();
  const sync = useSyncEngine();
  const messages = useOptionalClientEnv()?.directMessages;
  const session = useSpaceSessionStatus();
  return {
    kv: useKv(),
    timers: useTimers(),
    lifecycle,
    actor: useMyId(),
    device: useMyDeviceId(),
    client: useMutationClient(),
    prepare: () => liveSearchPreparation(messages),
    mayStart: () => !session?.readOnly,
    withdraw: useSearchWithdrawal(),
    connected: () =>
      lifecycle.isForeground() && lifecycle.isOnline() && sync.status().online,
  };
}

export function useSearchRecovery() {
  const env = useSearchDevice();
  const lifecycle = useAppLifecycle();
  const timers = useTimers();
  const [awake, setAwake] = createSignal(
    lifecycle.isForeground() && lifecycle.isOnline()
  );
  onCleanup(
    lifecycle.subscribe(() =>
      setAwake(lifecycle.isForeground() && lifecycle.isOnline())
    )
  );
  const ready = createMemo(() =>
    awake() && env.connected() && env.actor() && env.device()
      ? JSON.stringify([env.actor(), env.device()])
      : null
  );
  createSteadyEffect(ready, (owner) => {
    if (!owner) return;
    return untrack(() => recoverWhenConnected(env, timers));
  });
}

function recoverWhenConnected(
  env: SearchDevice,
  timers: ReturnType<typeof useTimers>
) {
  const journal = searchActivationLog(env);
  let current = true;
  let timer: unknown;
  const online = () => current && journal.current() && env.connected();
  const wait = (delay: number) =>
    new Promise<void>((resolve) => {
      timer = timers.setTimeout(resolve, delay);
    });
  async function retry() {
    for (const delay of [0, 1000, 2000, 4000, 8000]) {
      if (delay > 0) await wait(delay);
      if (!online()) return;
      try {
        await journal.recover();
        return;
      } catch {
        if (!online()) return;
      }
    }
  }
  void retry();
  return () => {
    current = false;
    if (timer !== undefined) timers.clearTimeout(timer);
  };
}

function withdrawal(
  actor: string,
  input: MutationArgs<typeof prepared>,
  requestId: string
) {
  return {
    requestId,
    pendingFind: input.requestId,
    searchId: opponentSearchId(actor, input.requestId),
    ...(input.spaceId === undefined ? {} : { spaceId: input.spaceId }),
    ...(input.spaceControl === undefined
      ? {}
      : { spaceControl: input.spaceControl }),
  };
}

type Accepted = ReturnType<typeof withdrawal>;

function searchLifetime(env: SearchDevice, outer?: AbortSignal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (outer?.aborted) abort();
  else outer?.addEventListener('abort', abort, { once: true });
  const unsubscribe = env.lifecycle?.subscribe((event) => {
    if (event === 'offline' || event === 'background') abort();
  });
  return {
    signal: controller.signal,
    close() {
      unsubscribe?.();
      outer?.removeEventListener('abort', abort);
    },
  };
}

async function prepareInput(args: unknown) {
  if (!isPlainRecord(args)) throw new Error('Invalid match settings.');
  const parsed = await parseStandardSchema(prepared.args, {
    ...args,
    phase: 'prepare',
  });
  if (!parsed.ok) throw new Error('Invalid match settings.');
  return parsed.value;
}

async function requestPreparation(
  client: SearchDevice['client'],
  input: MutationArgs<typeof prepared>,
  attempt: {
    readonly live: ReturnType<typeof liveSearchPreparation>;
    readonly signal: AbortSignal;
    readonly check: () => void;
  }
) {
  const { signal, check, live } = attempt;
  const pending = sendWithDeviceControl(client, prepared, input, {
    signal,
    check,
    send: live?.send,
  });
  const result = await raceUntilAborted(pending, signal);
  if (result === null) throw new Error('Search interrupted.');
  return result;
}

function startSearch(
  env: SearchDevice,
  createId: () => string,
  record: (stop: Accepted) => void
) {
  return async function find(args: unknown, signal: AbortSignal) {
    const journal = searchActivationLog(env);
    let live = env.prepare?.();
    const ownsRequest = () =>
      journal.current() && !signal.aborted && env.connected();
    const available = () =>
      ownsRequest() && env.mayStart?.() !== false && live?.current() !== false;
    const check = () => {
      if (!available()) throw new Error('Search interrupted.');
    };
    check();
    await journal.recover();
    const input = await prepareInput(args);
    check();
    live ??= env.prepare?.();
    const result = await requestPreparation(env.client, input, {
      signal,
      check,
      live,
    });
    if (!result.ok) return result;
    check();
    const stop = withdrawal(journal.actor, input, createId());
    const release = await journal.arm(stop, signal);
    let needsWithdrawal = false;
    try {
      if (!available()) {
        await journal.clear(input.requestId);
        throw new Error('Search interrupted.');
      }
      needsWithdrawal = true;
      const response = await raceUntilAborted(
        env.client.mutate(prepared, { ...input, phase: 'activate' }, signal),
        signal
      );
      if (
        response === null ||
        !ownsRequest() ||
        (response.ok && env.mayStart?.() === false)
      )
        throw new Error('Search interrupted.');
      if (response.ok) {
        record(stop);
        await journal.clear(input.requestId);
        needsWithdrawal = false;
      }
      return response;
    } finally {
      release();
      if (needsWithdrawal && env.connected() && journal.current())
        await journal.recover(input.requestId);
    }
  };
}

export function createSearchAdmission(
  env: SearchDevice,
  createId: () => string
) {
  let lastAccepted: Accepted | undefined;
  let acceptedDevice: string | undefined;
  const start = startSearch(env, createId, (stop) => {
    lastAccepted = stop;
    acceptedDevice = env.device();
  });
  return {
    async find(args: unknown, signal?: AbortSignal) {
      const lifetime = searchLifetime(env, signal);
      try {
        return await start(args, lifetime.signal);
      } finally {
        lifetime.close();
      }
    },
    async withdrawConfirmed(target: ConfirmedStop) {
      const stop = lastAccepted;
      const sent = await withdrawConfirmedSearch(
        env,
        stop,
        acceptedDevice,
        target
      );
      if (sent && lastAccepted === stop) lastAccepted = undefined;
      return sent;
    },
    withdrawPending: async (id: string, searchId: string) => {
      const stop = lastAccepted;
      if (
        stop?.pendingFind !== id ||
        stop.searchId !== searchId ||
        opponentSearchId(env.actor(), id) !== searchId
      ) {
        return searchActivationLog(env).cancel(id);
      }
      const result = await env.client.mutate(stopFindingOpponentMutation, stop);
      if (!result.ok)
        throw new Error(
          'Could not cancel this search. Check your connection and try again.'
        );
      if (lastAccepted === stop) lastAccepted = undefined;
    },
  };
}

export function useSearchAdmission() {
  return createSearchAdmission(useSearchDevice(), useCreateId());
}
