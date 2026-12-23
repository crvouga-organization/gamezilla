import {
  isCompanionMemory,
  NEW_MEMORY,
} from '@platform/game-companion-shared/companion-conversation';
import type { CompanionMemoryStore } from '@platform/game-companion-shared/companion-session';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { createKvState } from '@platform/kv-client/solid';
import { jsonKvCodec } from '@platform/kv-shared/kv-state-codec';
import { type Accessor, createSignal, untrack } from 'solid-js';

const COMPANION_MEMORY = {
  key: asKeyword('companion/memory'),
  default: NEW_MEMORY,
  codec: jsonKvCodec(asKeyword('companion/value'), isCompanionMemory),
};

export function useCompanionMemory(): CompanionMemoryStore & {
  readonly ready: Accessor<boolean>;
} {
  const [ready, setReady] = createSignal(false);
  const [memory, setMemory] = createKvState({
    ...COMPANION_MEMORY,
    onHydrated: () => setReady(true),
  });
  return { ready, read: () => untrack(memory), write: setMemory };
}
