import {
  isCompanionMemory,
  NEW_MEMORY,
} from '@pkgs/game-companion-shared-ts/companion-conversation';
import type { CompanionMemoryStore } from '@pkgs/game-companion-shared-ts/companion-session';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { createKvState } from '@pkgs/kv-root-client-ts/solid';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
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
