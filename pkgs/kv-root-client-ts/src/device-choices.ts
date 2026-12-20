import type { Keyword } from '@pkgs/keyword-shared-ts/keyword';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import type { KvStateCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { createSignal } from 'solid-js';
import { deviceTransaction } from './device-transaction';
import { decodePersistedRecord, useKvOptional } from './solid';

export function deviceChoices<T>(
  key: Keyword,
  codec: KvStateCodec<Record<string, T>>
) {
  const read = async (kv: Kv) =>
    decodePersistedRecord(await kv.get(key), codec) ?? {};
  function create(kv?: Kv) {
    const [choices, setChoices] = createSignal<Record<string, T>>({});
    const [hydrated, setHydrated] = createSignal(!kv);
    if (kv) {
      void read(kv)
        .then((saved) => setChoices((current) => ({ ...saved, ...current })))
        .catch(() => undefined)
        .finally(() => setHydrated(true));
    }
    function save(scope: string, choice: T) {
      setChoices((current) => ({ ...current, [scope]: choice }));
      if (!kv) return;
      void deviceTransaction(kv, key, async (tx) => {
        const saved = await read(tx);
        await tx.put(key, codec.encode({ ...saved, [scope]: choice }));
      }).catch(() => undefined);
    }
    return { choices, save, hydrated };
  }

  const devices = new WeakMap<Kv, ReturnType<typeof create>>();
  return function useChoices() {
    const kv = useKvOptional();
    if (!kv) return create();
    const prefs = devices.get(kv) ?? create(kv);
    devices.set(kv, prefs);
    return prefs;
  };
}
