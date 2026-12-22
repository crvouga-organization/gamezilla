import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';

type ServerPubSubSlot = {
  readonly set: (pubsub: PubSub | undefined) => void;
  readonly get: () => PubSub | undefined;
};

function createServerPubSubSlot(): ServerPubSubSlot {
  let current: PubSub | undefined;
  return {
    set: (pubsub) => {
      current = pubsub;
    },
    get: () => current,
  };
}

const slot = createServerPubSubSlot();

export function setServerPubSub(pubsub: PubSub | undefined): void {
  slot.set(pubsub);
}

export function serverPubSub(): PubSub | undefined {
  return slot.get();
}
