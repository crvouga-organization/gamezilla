import {
  type CompanionMemory,
  isCompanionMemory,
  NEW_MEMORY,
} from '@pkgs/game-companion-shared-ts/companion-conversation';
import type { CompanionMemoryStore } from '@pkgs/game-companion-shared-ts/companion-session';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { createKvState, useKvOptional } from '@pkgs/kv-root-client-ts/solid';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { type Accessor, createSignal, untrack } from 'solid-js';

const COMPANION_MEMORY = {
  key: asKeyword('companion/memory'),
  default: NEW_MEMORY,
  codec: jsonKvCodec(asKeyword('companion/value'), isCompanionMemory),
};

/** Where devices saved the memory before the companion had its name. */
const EARLIER_MEMORY = {
  key: asKeyword('coach/memory'),
  codec: jsonKvCodec(asKeyword('coach/value'), isCompanionMemory),
};

/** Moves memory a device saved under its earlier key, once, keeping newer memory. */
function adoptEarlierMemory(kv: Kv): Promise<CompanionMemory | null> {
  return kv.tx(async (tx) => {
    const earlier = await tx.get(EARLIER_MEMORY.key);
    if (earlier === null) return null;
    const memory = EARLIER_MEMORY.codec.decode(earlier);
    const adopted =
      memory !== undefined && (await tx.get(COMPANION_MEMORY.key)) === null
        ? memory
        : null;
    if (adopted !== null)
      await tx.put(
        COMPANION_MEMORY.key,
        COMPANION_MEMORY.codec.encode(adopted)
      );
    await tx.zap(EARLIER_MEMORY.key);
    return adopted;
  });
}

export function useCompanionMemory(): CompanionMemoryStore & {
  readonly ready: Accessor<boolean>;
} {
  const kv = useKvOptional();
  const [ready, setReady] = createSignal(false);
  const [memory, setMemory] = createKvState({
    ...COMPANION_MEMORY,
    onHydrated: () => {
      if (kv === undefined) {
        setReady(true);
        return;
      }
      void adoptEarlierMemory(kv)
        .then((adopted) => {
          if (adopted !== null) setMemory(adopted);
        })
        .catch(() => undefined)
        .finally(() => setReady(true));
    },
  });
  return { ready, read: () => untrack(memory), write: setMemory };
}
