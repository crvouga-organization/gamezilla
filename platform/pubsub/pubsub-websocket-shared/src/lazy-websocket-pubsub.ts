import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import type { PubSub } from '@platform/pubsub-shared/interface';
import { PubSubClosedError } from '@platform/pubsub-shared/pubsub-closed-error';
import { assertValidTopic } from '@platform/pubsub-shared/topic';
import { fullJitterDelayMs } from './reconnect-backoff';

const FIRST_RETRY_MS = 500;
const LONGEST_RETRY_MS = 30_000;

export type LazyPubSubOptions = {
  readonly timers: Timers;
  readonly random: () => number;
  readonly logger: Logger;
};

type Listener = {
  readonly attach: (instance: PubSub) => () => void;
  detach: (() => void) | null;
};

type LazyPubSubState = {
  loaded: PubSub | null;
  pending: Promise<PubSub> | null;
  closed: boolean;
  failures: number;
  retry: unknown;
  tryAgain: () => void;
  readonly subscribers: Set<Listener>;
  readonly watchers: Set<Listener>;
};

function waitFor(
  waiting: Set<Listener>,
  attach: Listener['attach']
): () => void {
  const listener: Listener = { attach, detach: null };
  waiting.add(listener);
  return () => {
    waiting.delete(listener);
    listener.detach?.();
    listener.detach = null;
  };
}

function attachWaiting(state: LazyPubSubState, instance: PubSub): void {
  for (const waiting of [state.subscribers, state.watchers]) {
    for (const listener of waiting) {
      const detach = listener.attach(instance);
      if (waiting.has(listener)) listener.detach = detach;
      else detach();
    }
    waiting.clear();
  }
}

function stopRetrying(state: LazyPubSubState, { timers }: LazyPubSubOptions) {
  if (state.retry !== null) timers.clearTimeout(state.retry);
  state.retry = null;
}

function createLazyPubSubLoader(
  state: LazyPubSubState,
  loadPubSub: () => Promise<PubSub>,
  options: LazyPubSubOptions
): () => Promise<PubSub> {
  const { timers, random, logger } = options;

  function arrived(instance: PubSub): PubSub {
    state.loaded = instance;
    stopRetrying(state, options);
    if (state.closed) instance.close();
    else attachWaiting(state, instance);
    return instance;
  }

  function failed(error: unknown): never {
    state.pending = null;
    if (!state.closed && state.retry === null && state.subscribers.size > 0) {
      const delay = fullJitterDelayMs(
        state.failures,
        FIRST_RETRY_MS,
        LONGEST_RETRY_MS,
        random
      );
      assert.nonNegative(delay, 'LazyPubSub: retry delay must not be negative');
      state.failures += 1;
      logger.warn('live connection could not be loaded; trying again', {
        error: String(error),
        delayMs: delay,
      });
      state.retry = timers.setTimeout(() => {
        state.retry = null;
        if (state.subscribers.size > 0) state.tryAgain();
      }, delay);
    }
    throw error;
  }

  function load(): Promise<PubSub> {
    if (state.loaded !== null) return Promise.resolve(state.loaded);
    state.pending ??= loadPubSub().then(arrived, failed);
    return state.pending;
  }

  state.tryAgain = () => {
    load().catch(() => undefined);
  };
  return load;
}

export function createLazyWebSocketPubSub(
  loadPubSub: () => Promise<PubSub>,
  options: LazyPubSubOptions
): PubSub {
  const state: LazyPubSubState = {
    loaded: null,
    pending: null,
    closed: false,
    failures: 0,
    retry: null,
    tryAgain: () => undefined,
    subscribers: new Set(),
    watchers: new Set(),
  };
  const load = createLazyPubSubLoader(state, loadPubSub, options);
  const assertOpen = (): void => {
    if (state.closed) throw new PubSubClosedError();
  };
  return {
    get mux() {
      return state.loaded?.mux;
    },
    get liveRequest() {
      return state.closed ? undefined : state.loaded?.liveRequest;
    },
    publish: async (topic, data) => {
      assertOpen();
      await (await load()).publish(topic, data);
    },
    subscribe: (topic, handler) => {
      assertOpen();
      assertValidTopic(topic);
      if (state.loaded !== null) return state.loaded.subscribe(topic, handler);
      const leave = waitFor(state.subscribers, (instance) =>
        instance.subscribe(topic, handler)
      );
      if (state.retry === null) load().catch(() => undefined);
      return leave;
    },
    status: () =>
      state.closed ? 'down' : (state.loaded?.status() ?? 'connecting'),
    connection: () => state.loaded?.connection?.() ?? null,
    look: async (how) => (await state.loaded?.look?.(how)) ?? false,
    onStatus: (cb) =>
      state.loaded !== null
        ? state.loaded.onStatus(cb)
        : waitFor(state.watchers, (instance) => {
            const stop = instance.onStatus(cb);
            cb(instance.status());
            return stop;
          }),
    close: () => {
      state.closed = true;
      stopRetrying(state, options);
      state.subscribers.clear();
      state.watchers.clear();
      state.loaded?.close();
    },
  };
}
