import type { Kv } from '@platform/kv-shared/interface';
import { createSignal, onCleanup } from 'solid-js';
import { deviceTransaction } from './device-transaction';
import {
  decodePersistedRecord,
  type KvStateOptions,
  useKvOptional,
} from './solid';

type Options<T> = Pick<
  KvStateOptions<T>,
  'key' | 'default' | 'codec' | 'persist'
>;
type Edit<T> = T | ((previous: T) => T);

function isEdit<T>(next: Edit<T>): next is (previous: T) => T {
  return typeof next === 'function';
}

function storage<T>(kv: Kv, options: Options<T>) {
  const { key, codec } = options;
  const read = async (tx: Kv) =>
    decodePersistedRecord(await tx.get(key), codec) ?? options.default;
  return {
    read: () => deviceTransaction(kv, key, read),
    write: (next: Edit<T>) =>
      deviceTransaction(kv, key, async (tx) => {
        const value = isEdit(next) ? next(await read(tx)) : next;
        await tx.put(key, codec.encode(value));
        return value;
      }),
  };
}

export function createConfirmedKvState<T>(options: Options<T>) {
  const kv = useKvOptional();
  const device = kv && options.persist !== false ? storage(kv, options) : null;
  const [record, setRecord] = createSignal({ value: options.default });
  const [writes, setWrites] = createSignal(0);
  const [loadFailed, setLoadFailed] = createSignal(false);
  let disposed = false;
  const publish = (saved: T) => {
    if (disposed) return;
    setRecord({ value: saved });
    setLoadFailed(false);
  };
  const refresh = () => {
    void device?.read().then(publish, () => {
      if (!disposed) setLoadFailed(true);
    });
  };
  const stop = device
    ? kv?.onChangeElsewhere?.(options.key, refresh)
    : undefined;
  refresh();
  onCleanup(() => {
    disposed = true;
    stop?.();
  });
  async function update(next: Edit<T>): Promise<boolean> {
    if (!device || disposed) return false;
    setWrites((count) => count + 1);
    try {
      const saved = await device.write(next);
      publish(saved);
      return true;
    } catch {
      return false;
    } finally {
      if (!disposed) setWrites((count) => count - 1);
    }
  }
  return {
    value: () => record().value,
    available: device !== null,
    pending: () => writes() > 0,
    loadFailed,
    update,
  };
}
