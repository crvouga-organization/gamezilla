import { useClock } from '@platform/clock-client/solid';
import type { Keyword } from '@platform/keyword-shared/keyword';
import type { Kv, KvRecord } from '@platform/kv-shared/interface';
import type { KvStateCodec } from '@platform/kv-shared/kv-state-codec';
import type { Logger } from '@platform/logger-shared/logger';
import { createLogger } from '@platform/logger-shared/logger';
import { defineContext } from '@platform/solid-context-client/define-context';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createSignal,
  onCleanup,
  type ParentProps,
} from 'solid-js';

const KvContext = defineContext<Kv>('Kv');

export type KvProviderProps = ParentProps<{ readonly value: Kv }>;

export const KvProvider: (props: KvProviderProps) => JSX.Element =
  KvContext.Provider;

export function useKv(): Kv {
  return KvContext.use();
}

export function useKvOptional(): Kv | undefined {
  return KvContext.useOptional();
}

export type KvStateOptions<T> = {
  readonly key: Keyword;
  readonly default: T;
  readonly codec: KvStateCodec<T>;
  readonly persist?: boolean;
  readonly onHydrated?: () => void;
};

export type KvStateSetter<T> = (next: T | ((prev: T) => T)) => void;

export function decodePersistedRecord<T>(
  record: KvRecord | null,
  codec: KvStateCodec<T>
): T | null {
  if (record === null) return null;
  const decoded = codec.decode(record);
  return decoded ?? null;
}

function isUpdater<T>(
  updater: T | ((prev: T) => T)
): updater is (prev: T) => T {
  return typeof updater === 'function';
}

function persistValue<T>(args: {
  readonly kv: Kv;
  readonly key: Keyword;
  readonly codec: KvStateCodec<T>;
  readonly value: T;
  readonly log: Logger;
}): void {
  const { kv, key, codec, value, log } = args;
  void kv.put(key, codec.encode(value)).catch((error: unknown) => {
    log.error('persist failed', {
      key,
      error: error instanceof Error ? error.message : String(error),
    });
  });
}

function storedNow<T>(
  kv: Kv,
  key: Keyword,
  codec: KvStateCodec<T>
): { readonly value: T | null } | undefined {
  try {
    const record = kv.peek?.(key);
    if (record === undefined) return undefined;
    return { value: decodePersistedRecord(record, codec) };
  } catch {
    return undefined;
  }
}

export function createKvState<T>(
  options: KvStateOptions<T>
): [Accessor<T>, KvStateSetter<T>] {
  const { key, default: defaultValue, codec, persist = true } = options;
  const kv = KvContext.useOptional();
  const clock = useClock();
  const log = createLogger({ name: 'kv-state', now: clock.now });
  const enabled = kv !== undefined && persist;

  const known = enabled ? storedNow(kv, key, codec) : undefined;
  const initial = known?.value ?? defaultValue;

  const [box, setBox] = createSignal<{ readonly value: T }>(
    { value: initial },
    { equals: (previous, next) => previous.value === next.value }
  );
  const value = (): T => box().value;
  let latest = initial;
  const write = (next: T): void => {
    latest = next;
    setBox({ value: next });
  };
  let generation = 0;
  let cancelled = false;
  const notifyHydrated = (): void => {
    if (!cancelled) options.onHydrated?.();
  };
  onCleanup(() => {
    cancelled = true;
  });

  if (enabled && known === undefined) {
    const myGen = ++generation;
    void kv
      .get(key)
      .then((record) => {
        if (cancelled || myGen !== generation) return;
        const decoded = decodePersistedRecord(record, codec);
        if (decoded === null) return;
        write(decoded);
      })
      .catch((error: unknown) => {
        log.error('hydrate failed', {
          key,
          error: error instanceof Error ? error.message : String(error),
        });
      })
      .finally(notifyHydrated);
  } else {
    queueMicrotask(notifyHydrated);
  }

  const setValue: KvStateSetter<T> = (updater) => {
    const next = isUpdater(updater) ? updater(latest) : updater;
    write(next);
    if (enabled) {
      generation += 1;
      persistValue({ kv, key, codec, value: next, log });
    }
  };

  return [value, setValue];
}
